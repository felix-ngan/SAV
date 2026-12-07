import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthorizationError } from "@/infrastructure/auth/session";
import { DomainError } from "@/domain/claims/types";

export function handleApiError(err: unknown) {
  if (err instanceof AuthorizationError) {
    return NextResponse.json(
      { error: err.message, code: err.statusCode === 401 ? "UNAUTHORIZED" : "FORBIDDEN" },
      { status: err.statusCode }
    );
  }
  if (err instanceof DomainError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.statusCode }
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Données invalides.",
        code: "VALIDATION_ERROR",
        issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      { status: 400 }
    );
  }
  console.error("[SAV API Error]", err);
  return NextResponse.json(
    { error: "Erreur interne du serveur.", code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
