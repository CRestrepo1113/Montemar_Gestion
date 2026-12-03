import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { getClientEnv } from "@/lib/env";
import { getFirestoreDb } from "@/lib/firebase/client";
import { mapAuthErrorToMessage } from "@/lib/auth/auth-errors";
import {
  createBranchManagerSchema,
  updateBranchManagerSchema,
  type CreateBranchManagerInput,
  type UpdateBranchManagerInput,
} from "@/lib/validators/auth";
import { branchInputSchema, type BranchInput } from "@/lib/validators/branch";
import type { UserProfile } from "@/types/auth";
import type { Branch } from "@/types/branch";

function toIsoDate(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  return null;
}

function mapBranchDoc(id: string, data: Record<string, unknown>): Branch {
  return {
    id,
    name: typeof data.name === "string" ? data.name : "",
    code: typeof data.code === "string" ? data.code : "",
    address: typeof data.address === "string" ? data.address : "",
    phone: typeof data.phone === "string" ? data.phone : "",
    active: data.active === true,
    createdAt: toIsoDate(data.createdAt),
  };
}

function mapUserDoc(uid: string, data: Record<string, unknown>): UserProfile {
  return {
    uid,
    email: typeof data.email === "string" ? data.email : "",
    displayName: typeof data.displayName === "string" ? data.displayName : "",
    role: data.role === "admin" ? "admin" : "branch_manager",
    branchId: typeof data.branchId === "string" ? data.branchId : null,
    active: data.active === true,
    createdAt: toIsoDate(data.createdAt),
  };
}

export async function listBranches(): Promise<Branch[]> {
  const db = getFirestoreDb();
  const snapshot = await getDocs(
    query(collection(db, "branches"), orderBy("name", "asc")),
  );
  return snapshot.docs.map((item) =>
    mapBranchDoc(item.id, item.data() as Record<string, unknown>),
  );
}

export async function getBranchById(branchId: string): Promise<Branch | null> {
  const db = getFirestoreDb();
  const snapshot = await getDoc(doc(db, "branches", branchId));
  if (!snapshot.exists()) {
    return null;
  }
  return mapBranchDoc(
    snapshot.id,
    snapshot.data() as Record<string, unknown>,
  );
}

export async function createBranch(rawInput: BranchInput): Promise<Branch> {
  const parsed = branchInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos de sucursal inválidos.",
    );
  }

  const db = getFirestoreDb();
  const existingWithCode = await getDocs(
    query(
      collection(db, "branches"),
      where("code", "==", parsed.data.code),
    ),
  );
  if (!existingWithCode.empty) {
    throw new Error(
      `Ya existe un Punto de Venta con el código ${parsed.data.code}.`,
    );
  }

  const docRef = await addDoc(collection(db, "branches"), {
    name: parsed.data.name,
    code: parsed.data.code,
    address: parsed.data.address,
    phone: parsed.data.phone,
    active: parsed.data.active,
    createdAt: serverTimestamp(),
  });

  return {
    id: docRef.id,
    ...parsed.data,
    createdAt: new Date().toISOString(),
  };
}

export async function updateBranch(
  branchId: string,
  rawInput: BranchInput,
): Promise<void> {
  const parsed = branchInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos de sucursal inválidos.",
    );
  }

  const db = getFirestoreDb();
  const existingWithCode = await getDocs(
    query(
      collection(db, "branches"),
      where("code", "==", parsed.data.code),
    ),
  );
  const conflict = existingWithCode.docs.find((item) => item.id !== branchId);
  if (conflict) {
    throw new Error(
      `Ya existe otro Punto de Venta con el código ${parsed.data.code}.`,
    );
  }

  await updateDoc(doc(db, "branches", branchId), {
    name: parsed.data.name,
    code: parsed.data.code,
    address: parsed.data.address,
    phone: parsed.data.phone,
    active: parsed.data.active,
  });
}

export async function toggleBranchActive(
  branchId: string,
  active: boolean,
): Promise<void> {
  const db = getFirestoreDb();
  await updateDoc(doc(db, "branches", branchId), { active });
}

export async function listBranchManagers(): Promise<UserProfile[]> {
  const db = getFirestoreDb();
  const snapshot = await getDocs(
    query(collection(db, "users"), where("role", "==", "branch_manager")),
  );
  return snapshot.docs
    .map((item) => mapUserDoc(item.id, item.data() as Record<string, unknown>))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "es"));
}

/**
 * Crea un usuario branch_manager usando una instancia secundaria temporal de
 * Firebase Auth en memoria para NO cerrar la sesión activa del Administrador
 * (docs/02_ARCHITECTURE.md §4).
 */
export async function createBranchManagerUser(
  rawInput: CreateBranchManagerInput,
): Promise<UserProfile> {
  const parsed = createBranchManagerSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos del encargado inválidos.",
    );
  }

  const db = getFirestoreDb();
  const branch = await getBranchById(parsed.data.branchId);
  if (!branch) {
    throw new Error("El Punto de Venta seleccionado no existe.");
  }

  const env = getClientEnv();
  const secondaryAppName = `user-creator-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let secondaryApp: FirebaseApp | null = null;
  let secondaryAuth: Auth | null = null;
  let createdAuthUser: User | null = null;

  try {
    secondaryApp = initializeApp(env.firebase, secondaryAppName);
    secondaryAuth = getAuth(secondaryApp);

    if (env.useFirebaseEmulator) {
      connectAuthEmulator(secondaryAuth, "http://127.0.0.1:9099", {
        disableWarnings: true,
      });
    }

    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      parsed.data.email,
      parsed.data.password,
    );
    createdAuthUser = credential.user;

    await setDoc(doc(db, "users", credential.user.uid), {
      email: parsed.data.email,
      displayName: parsed.data.displayName,
      role: "branch_manager",
      branchId: parsed.data.branchId,
      active: true,
      createdAt: serverTimestamp(),
    });

    return {
      uid: credential.user.uid,
      email: parsed.data.email,
      displayName: parsed.data.displayName,
      role: "branch_manager",
      branchId: parsed.data.branchId,
      active: true,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    // Si Auth creó el usuario pero falló Firestore, evita dejar cuenta huérfana
    if (createdAuthUser) {
      await deleteUser(createdAuthUser).catch(() => {});
    }
    throw new Error(mapAuthErrorToMessage(error));
  } finally {
    if (secondaryAuth) {
      await firebaseSignOut(secondaryAuth).catch(() => {});
    }
    if (secondaryApp) {
      await deleteApp(secondaryApp).catch(() => {});
    }
  }
}

export async function updateBranchManagerAccess(
  uid: string,
  rawInput: UpdateBranchManagerInput,
): Promise<void> {
  const parsed = updateBranchManagerSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos del encargado inválidos.",
    );
  }

  const db = getFirestoreDb();
  const branch = await getBranchById(parsed.data.branchId);
  if (!branch) {
    throw new Error("El Punto de Venta seleccionado no existe.");
  }

  await updateDoc(doc(db, "users", uid), {
    displayName: parsed.data.displayName,
    branchId: parsed.data.branchId,
    active: parsed.data.active,
  });
}
