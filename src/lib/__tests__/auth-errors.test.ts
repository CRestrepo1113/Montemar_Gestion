import { FirebaseError } from "firebase/app";
import { describe, expect, it } from "vitest";
import { mapAuthErrorToMessage } from "@/lib/auth/auth-errors";

describe("mapAuthErrorToMessage (T1.3)", () => {
  it("unifica errores de credenciales inválidas sin revelar existencia de cuentas", () => {
    const msg1 = mapAuthErrorToMessage(
      new FirebaseError("auth/user-not-found", "User not found"),
    );
    const msg2 = mapAuthErrorToMessage(
      new FirebaseError("auth/wrong-password", "Wrong password"),
    );
    const msg3 = mapAuthErrorToMessage(
      new FirebaseError("auth/invalid-credential", "Invalid credential"),
    );

    expect(msg1).toBe("Correo o contraseña incorrectos.");
    expect(msg2).toBe(msg1);
    expect(msg3).toBe(msg1);
  });

  it("traduce errores de correo duplicado y límite de intentos", () => {
    expect(
      mapAuthErrorToMessage(
        new FirebaseError("auth/email-already-in-use", "Exists"),
      ),
    ).toBe("Ya existe una cuenta registrada con ese correo.");
    expect(
      mapAuthErrorToMessage(
        new FirebaseError("auth/too-many-requests", "Rate limit"),
      ),
    ).toContain("Demasiados intentos");
  });
});
