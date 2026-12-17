export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Recurso") => new HttpError(404, "not_found", `${what} no encontrado`);
export const badRequest = (message: string, details?: unknown) => new HttpError(400, "bad_request", message, details);
export const unauthorized = () => new HttpError(401, "unauthorized", "Inicia sesión para continuar");
export const forbidden = () => new HttpError(403, "forbidden", "No tienes permiso para esta acción");
export const conflict = (message: string) => new HttpError(409, "conflict", message);
