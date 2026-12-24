import { createMediaQuery } from "./media-query";

/** Touch screens without a precise pointer: phones, tablets. */
export const isCoarsePointer = createMediaQuery("(pointer: coarse)");
