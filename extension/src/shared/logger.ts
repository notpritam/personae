// extension/src/shared/logger.ts
// Tagged logger — every extension log goes through here so the user can
// filter the devtools console with "[Personae]".

const TAG = "[Personae]";

export const log = {
  info: (msg: string, ctx?: unknown): void => {
    if (ctx === undefined) console.log(TAG, msg);
    else console.log(TAG, msg, ctx);
  },
  warn: (msg: string, ctx?: unknown): void => {
    if (ctx === undefined) console.warn(TAG, msg);
    else console.warn(TAG, msg, ctx);
  },
  error: (msg: string, ctx?: unknown): void => {
    if (ctx === undefined) console.error(TAG, msg);
    else console.error(TAG, msg, ctx);
  },
};
