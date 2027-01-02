import { NextResponse } from "next/server";
import { getSession } from "@/server/session";
import { ASSIGNED_FLOAT_CENTS, getOpenShift } from "@/server/shifts";
import { errorResponse, handle } from "../../responses";
import { readCode } from "../../session-cookie";

export const GET = handle(async (request) => {
  const session = await getSession(readCode(request));
  if (!session) return errorResponse("UNAUTHENTICATED");

  const shift = await getOpenShift(session.cashierId);
  return NextResponse.json({ assignedFloatCents: ASSIGNED_FLOAT_CENTS, shift });
});
