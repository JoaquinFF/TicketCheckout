import { NextResponse } from "next/server";
import { getSession } from "@/server/session";
import { getShift } from "@/server/shifts";
import { errorResponse, handle } from "../../responses";
import { id } from "../../schemas";
import { readCode } from "../../session-cookie";

export const GET = handle(async (request, context: RouteContext<"/api/shifts/[shiftId]">) => {
  const session = await getSession(readCode(request));
  if (!session) return errorResponse("UNAUTHENTICATED");

  const shiftId = id.safeParse((await context.params).shiftId);
  if (!shiftId.success) return errorResponse("INVALID_REQUEST");

  const shift = await getShift(session.cashierId, shiftId.data);
  return shift ? NextResponse.json(shift) : errorResponse("SHIFT_NOT_FOUND");
});
