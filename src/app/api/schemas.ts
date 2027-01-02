import { z } from "zod";

// Same rules as CashierId, Id and Cents in openapi.yaml.
export const cashierId = z.string().regex(/^[A-Za-z0-9_-]{1,50}$/);
export const id = z.string().regex(/^[0-9a-f]{24}$/);
export const cents = z.int().min(0).max(10_000_000);
