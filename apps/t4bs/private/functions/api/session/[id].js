import { json, error, playerIdentity } from "../../_shared/util.js";
import { gameEngine } from "../../_shared/game.js";

export const onRequestGet = async ({ request, params, env }) => {
  const who = await playerIdentity(request, env);
  const r = await gameEngine(env, who.key).resumeSession(params.id);
  return r.error ? error(r.error, 404) : json(r);
};
