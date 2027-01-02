import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/server/session";
import { openShift } from "@/server/shifts";
import { readJson } from "../read-json";
import { errorResponse, handle } from "../responses";
import { cashierId, cents } from "../schemas";
import { readCode } from "../session-cookie";

// Same rules as OpenShiftRequest in openapi.yaml.
const openShiftRequest = z.strictObject({ cashierId, openingFloatCents: cents });

export const POST = handle(async (request) => {
  const session = await getSession(readCode(request));
  if (!session) return errorResponse("UNAUTHENTICATED");

  const body = openShiftRequest.safeParse(await readJson(request));
  if (!body.success) return errorResponse("INVALID_REQUEST");
  // Only compared. The shift belongs to the cashier of the session (OPEN-6, AUTH-2).
  if (body.data.cashierId !== session.cashierId) return errorResponse("SESSION_CHANGED");

  const result = await openShift(session.cashierId, body.data.openingFloatCents);
  if (result.status === "already-open") return errorResponse("SHIFT_ALREADY_OPEN");
  return NextResponse.json(result.shift, { status: 201 });
});
