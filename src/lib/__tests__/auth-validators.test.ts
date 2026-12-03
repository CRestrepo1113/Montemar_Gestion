import { describe, expect, it } from "vitest";
import {
  createBranchManagerSchema,
  loginSchema,
  updateBranchManagerSchema,
  userProfileDocSchema,
} from "@/lib/validators/auth";
import { branchInputSchema } from "@/lib/validators/branch";

describe("validadores de autenticación y RBAC (T1.3 / T1.4)", () => {
  it("normaliza correo a minúsculas y valida loginSchema", () => {
    const parsed = loginSchema.parse({
      email: "  Admin@Montemar.COM  ",
      password: "Password123",
    });

    expect(parsed.email).toBe("admin@montemar.com");
    expect(parsed.password).toBe("Password123");
  });

  it("rechaza correos inválidos o contraseñas demasiado cortas", () => {
    expect(
      loginSchema.safeParse({ email: "no-es-correo", password: "Password123" })
        .success,
    ).toBe(false);
    expect(
      loginSchema.safeParse({ email: "admin@montemar.com", password: "123" })
        .success,
    ).toBe(false);
  });

  it("exige branchId obligatorio cuando el rol es branch_manager", () => {
    expect(
      userProfileDocSchema.safeParse({
        email: "pdv@montemar.com",
        displayName: "Encargado",
        role: "branch_manager",
        branchId: null,
        active: true,
      }).success,
    ).toBe(false);

    expect(
      userProfileDocSchema.safeParse({
        email: "pdv@montemar.com",
        displayName: "Encargado",
        role: "branch_manager",
        branchId: "branch-centro",
        active: true,
      }).success,
    ).toBe(true);

    expect(
      userProfileDocSchema.safeParse({
        email: "admin@montemar.com",
        displayName: "Admin",
        role: "admin",
        branchId: null,
        active: true,
      }).success,
    ).toBe(true);
  });

  it("exige contraseña >= 8 caracteres al crear branch_manager", () => {
    expect(
      createBranchManagerSchema.safeParse({
        email: "pdv@montemar.com",
        password: "short",
        displayName: "Laura Gómez",
        branchId: "branch-1",
      }).success,
    ).toBe(false);

    const parsed = createBranchManagerSchema.parse({
      email: "  PDV1@Montemar.com ",
      password: "Segura2026!",
      displayName: "  Laura Gómez  ",
      branchId: "branch-1",
    });

    expect(parsed.email).toBe("pdv1@montemar.com");
    expect(parsed.displayName).toBe("Laura Gómez");
  });

  it("valida actualización de acceso de encargado", () => {
    const ok = updateBranchManagerSchema.safeParse({
      displayName: "Laura Gómez",
      branchId: "branch-2",
      active: false,
    });
    expect(ok.success).toBe(true);
  });
});

describe("branchInputSchema (T1.4)", () => {
  it("normaliza código a mayúsculas y limpia espacios", () => {
    const parsed = branchInputSchema.parse({
      name: "  Sucursal Centro  ",
      code: " pdv-01 ",
      address: "  Av. Principal 123 ",
      phone: " 3001234567 ",
      active: true,
    });

    expect(parsed.name).toBe("Sucursal Centro");
    expect(parsed.code).toBe("PDV-01");
    expect(parsed.address).toBe("Av. Principal 123");
    expect(parsed.phone).toBe("3001234567");
  });

  it("rechaza códigos con espacios internos o caracteres no permitidos", () => {
    expect(
      branchInputSchema.safeParse({
        name: "Sucursal Norte",
        code: "PDV 01!",
        active: true,
      }).success,
    ).toBe(false);
  });
});
