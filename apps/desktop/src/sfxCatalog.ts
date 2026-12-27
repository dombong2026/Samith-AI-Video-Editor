import { whip, whoosh, mouseClick } from "@remotion/sfx";
// Only assets with individually documented CC0 provenance are offered.
export const sfxCatalog = [
  {key: "whip", url: whip, label: "Whip", km: "សំឡេងរំពាត់"},
  {key: "whoosh", url: whoosh, label: "Whoosh", km: "សំឡេងខ្យល់"},
  {key: "mouse-click", url: mouseClick, label: "Mouse click", km: "សំឡេងចុចកណ្ដុរ"},
] as const;
