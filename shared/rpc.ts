import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const destination = z.object({
  appId: z.string().trim().regex(/^cli_[a-zA-Z0-9_]+$/),
  email: z.string().trim().email(),
});
export const configuration = destination.extend({ appSecret: z.string().trim().min(1) });
export type Configuration = z.infer<typeof configuration>;

export const readDestination = defineRpc({
  name: "destination.read",
  input: z.object({}),
  output: destination.nullable(),
});

export const activate = defineRpc({
  name: "destination.activate",
  input: configuration,
  output: z.object({ error: z.string().nullable() }),
});
