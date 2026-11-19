/** Traduction commune des erreurs d'action Support. */
export function supportActionError(error: string): string {
  return error === "forbidden"
    ? "Action réservée au dev principal, ou session expirée."
    : error;
}
