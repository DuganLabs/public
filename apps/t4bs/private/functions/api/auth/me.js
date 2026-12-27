import { json, currentUser, publicPlayer } from "../../_shared/util.js";

export const onRequestGet = async ({ request, env }) => {
  return json({ user: await publicPlayer(await currentUser(request, env), env) });
};
