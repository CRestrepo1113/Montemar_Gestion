import { FirebaseError } from "firebase/app";

export function mapAuthErrorToMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case "auth/invalid-credential":
      case "auth/user-not-found":
      case "auth/wrong-password":
      case "auth/invalid-email":
        return "Correo o contraseña incorrectos.";
      case "auth/user-disabled":
        return "Esta cuenta está deshabilitada.";
      case "auth/too-many-requests":
        return "Demasiados intentos. Espera unos minutos e intenta de nuevo.";
      case "auth/network-request-failed":
        return "Sin conexión con el servidor. Verifica tu red.";
      case "auth/email-already-in-use":
        return "Ya existe una cuenta registrada con ese correo.";
      case "auth/weak-password":
        return "La contraseña es demasiado débil (mínimo 8 caracteres).";
      case "permission-denied":
        return "Tu cuenta no tiene permisos activos para ingresar.";
      default:
        return "No fue posible completar la autenticación.";
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return "Ocurrió un error inesperado al autenticar.";
}
