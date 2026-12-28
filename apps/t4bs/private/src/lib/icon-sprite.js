import { iconSprite, pickerIcons } from "../../../../../libs/basenative/src/icons.js";

// Both the pre-rendered document and the client entry must support the
// same controls when the player moves between the game and workspaces.
export const gameIconSprite = iconSprite([
  ...pickerIcons, "system", "light", "dark", "arrow", "help", "bolt", "heart", "diamond",
]);
