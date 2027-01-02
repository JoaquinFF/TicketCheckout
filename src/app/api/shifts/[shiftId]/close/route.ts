import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/server/session";
import { closeShift } from "@/server/shifts";
import { readJson } from "../../../read-json";
import { errorResponse, handle } from "../../../responses";
import { cents, id } from "../../../schemas";
import { readCode } from "../../../session-cookie";

// Same rules as CloseShiftRequest in openapi.yaml.
const closeShiftRequest = z.strictObject({ countedCashCents: cents });

type Context = RouteContext<"/api/shifts/[shiftId]/close">;

export const POST = handle(async (request, context: Context) => {
  const session = await getSession(readCode(request));
  if (!session) return errorResponse("UNAUTHENTICATED");

  const shiftId = id.safeParse((await context.params).shiftId);
  const body = closeShiftRequest.safeParse(await readJson(request));
  if (!shiftId.success || !body.success) return errorResponse("INVALID_REQUEST");

  const result = await closeShift(session.cashierId, shiftId.data, body.data.countedCashCents);
  if (result.status === "not-found") return errorResponse("SHIFT_NOT_FOUND");
  if (result.status === "closed-with-another-count") return errorResponse("SHIFT_CLOSED");
  return NextResponse.json(result.shift);
});
