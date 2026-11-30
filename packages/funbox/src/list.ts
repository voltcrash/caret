import { FunboxName } from "@caret/schemas/configs";
import nativeFunboxes from "../../../crates/typing-engine/data/funboxes.json" with { type: "json" };
import {
  FunboxCSSModification,
  FunboxForcedConfig,
  FunboxMetadata,
  FunboxProperty,
} from "./types";

type NativeFunbox = {
  name: FunboxName;
  properties: FunboxProperty[];
  frontendFunctions: string[];
  frontendForcedConfig: FunboxForcedConfig;
  canGetPb: boolean;
  difficultyLevel: number;
  cssModifications: FunboxCSSModification[];
};

type FunboxCopy = {
  description: string;
  alias?: string;
};

const copy: Record<FunboxName, FunboxCopy> = {
  "58008": {
    description: "A special mode for accountants.",
    alias: "numbers",
  },
  mirror: {
    description: "Everything is mirrored!",
  },
  upside_down: {
    description: "Everything is upside down!",
  },
  nausea: {
    description: "I think I'm gonna be sick.",
  },
  round_round_baby: {
    description:
      "...right round, like a record baby. Right, round round round.",
  },
  simon_says: {
    description: "Type what simon says.",
  },
  tts: {
    description: "Listen closely.",
  },
  choo_choo: {
    description: "All the letters are spinning!",
  },
  arrows: {
    description: "Play it on a pad!",
  },
  rAnDoMcAsE: {
    description: "raNdomIze ThE CApitaLizatIon Of EveRY LeTtEr.",
  },
  sPoNgEcAsE: {
    description: "I kInDa LiKe HoW iNeFfIcIeNt QwErTy Is.",
  },
  capitals: {
    description: "Capitalize Every Word.",
  },
  layout_mirror: {
    description: "Mirror the keyboard layout",
  },
  layoutfluid: {
    description:
      "Switch between layouts specified below proportionately to the length of the test.",
  },
  earthquake: {
    description: "Everybody get down! The words are shaking!",
  },
  space_balls: {
    description: "In a galaxy far far away.",
  },
  gibberish: {
    description: "Anvbuefl dizzs eoos alsb?",
  },
  ascii: {
    description: "Where was the ampersand again?. Only ASCII characters.",
  },
  specials: {
    description: "!@#$%^&*. Only special characters.",
  },
  plus_zero: {
    description: "React quickly! Only the current word is visible.",
  },
  plus_one: {
    description: "Only one future word is visible.",
  },
  plus_two: {
    description: "Only two future words are visible.",
  },
  plus_three: {
    description: "Only three future words are visible.",
  },
  read_ahead_easy: {
    description: "Only the current word is invisible.",
  },
  read_ahead: {
    description: "Current and the next word are invisible!",
  },
  read_ahead_hard: {
    description: "Current and the next two words are invisible!",
  },
  memory: {
    description: "Test your memory. Remember the words and type them blind.",
  },
  nospace: {
    description: "Whoneedsspacesanyway?",
  },
  poetry: {
    description: "Practice typing some beautiful prose.",
  },
  wikipedia: {
    description: "Practice typing wikipedia sections.",
  },
  weakspot: {
    description: "Focus on slow and mistyped letters.",
  },
  pseudolang: {
    description: "Nonsense words that look like the current language.",
  },
  IPv4: {
    alias: "network",
    description: "For sysadmins.",
  },
  IPv6: {
    alias: "network",
    description: "For sysadmins with a long beard.",
  },
  binary: {
    description:
      "01000010 01100101 01100101 01110000 00100000 01100010 01101111 01101111 01110000 00101110",
  },
  hexadecimal: {
    description:
      "0x38 0x20 0x74 0x69 0x6D 0x65 0x73 0x20 0x6D 0x6F 0x72 0x65 0x20 0x62 0x6F 0x6F 0x70 0x21",
  },
  zipf: {
    description:
      "Words are generated according to Zipf's law. (not all languages will produce Zipfy results, use with caution)",
  },
  morse: {
    description: "-.../././.--./ -.../---/---/.--./-.-.--/ ",
  },
  crt: {
    description: "Go back to the 1980s",
  },
  backwards: {
    description: "...sdrawkcab epyt ot yrt woN",
  },
  ddoouubblleedd: {
    description: "TTyyppee eevveerryytthhiinngg ttwwiiccee..",
  },
  instant_messaging: {
    description: "Who needs shift anyway?",
  },
  underscore_spaces: {
    description: "Underscores_are_better.",
  },
  ALL_CAPS: {
    description: "WHY ARE WE SHOUTING?",
  },
  polyglot: {
    description: "Use words from multiple languages in a single test.",
  },
  asl: {
    description: "Practice american sign language.",
  },
  rot13: {
    description: "Vg znl abg or frpher, ohg vg vf sha gb glcr!",
  },
  no_quit: {
    description: "You can't restart the test.",
  },
};

const entries = nativeFunboxes as NativeFunbox[];
const list = {} as Record<FunboxName, FunboxMetadata>;
const ordered: FunboxMetadata[] = [];

for (const entry of entries) {
  const ui = copy[entry.name];
  if (ui === undefined) {
    throw new Error(`Missing UI copy for native funbox: ${entry.name}`);
  }
  const metadata: FunboxMetadata = {
    name: entry.name,
    description: ui.description,
    ...(ui.alias !== undefined ? { alias: ui.alias } : {}),
    canGetPb: entry.canGetPb,
    difficultyLevel: entry.difficultyLevel,
    ...(entry.properties.length > 0 ? { properties: entry.properties } : {}),
    ...(Object.keys(entry.frontendForcedConfig).length > 0
      ? { frontendForcedConfig: entry.frontendForcedConfig }
      : {}),
    ...(entry.frontendFunctions.length > 0
      ? { frontendFunctions: entry.frontendFunctions }
      : {}),
    ...(entry.cssModifications.length > 0
      ? { cssModifications: entry.cssModifications }
      : {}),
  };
  list[entry.name] = metadata;
  ordered.push(metadata);
}

for (const name of Object.keys(copy) as FunboxName[]) {
  if (list[name] === undefined) {
    throw new Error(`Missing native funbox metadata for: ${name}`);
  }
}

export function getObject(): Record<FunboxName, FunboxMetadata> {
  return list;
}

export function getFunboxNames(): FunboxName[] {
  return ordered.map((entry) => entry.name);
}

export function getList(): FunboxMetadata[] {
  return [...ordered];
}

export function getFunbox(name: FunboxName): FunboxMetadata;
export function getFunbox(names: FunboxName[]): FunboxMetadata[];
export function getFunbox(
  nameOrNames: FunboxName | FunboxName[],
): FunboxMetadata | FunboxMetadata[] {
  if (nameOrNames === undefined) return [];
  if (Array.isArray(nameOrNames)) {
    const out: (FunboxMetadata | undefined)[] = nameOrNames.map(
      (name) => getObject()[name],
    );

    if (out.includes(undefined)) {
      throw new Error(
        `One of the funboxes is invalid: ${nameOrNames.toString()}`,
      );
    }

    // includes(undefined) rejects missing entries and sparse input arrays.
    return out as FunboxMetadata[];
  } else {
    const out = getObject()[nameOrNames];

    if (out === undefined) {
      throw new Error(`Invalid funbox name: ${nameOrNames}`);
    }

    return out;
  }
}
