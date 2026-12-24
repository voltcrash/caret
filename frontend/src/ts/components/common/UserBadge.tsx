import { JSXElement, Show } from "solid-js";

import {
  badges,
  UserBadge as UserBadgeType,
} from "../../controllers/badge-controller";
import { cn } from "../../utils/cn";
import { Balloon, BalloonProps } from "./Balloon";
import { Fa } from "./Fa";

export function UserBadge(props: {
  id?: number;
  iconOnly?: true;
  class?: string;
  balloon?: Omit<BalloonProps, "text">;
  alwaysShowText?: true;
  hideDescription?: boolean;
}): JSXElement {
  const badge = (): UserBadgeType | undefined =>
    props.id !== undefined ? badges[props.id] : undefined;

  return (
    <Show when={badge() !== undefined}>
      <Balloon
        class={cn(
          "max-w-full rounded-[0.5em] px-[0.5em] py-[0.25em] text-em-xs whitespace-nowrap",
          !props.iconOnly && "flex items-center",
          props.class,
        )}
        text={props.hideDescription ? "" : (badge()?.description ?? "")}
        {...props.balloon}
        style={{
          background: badge()?.background ?? "inherit",
          color: badge()?.color ?? "inherit",
          ...badge()?.customStyle,
        }}
      >
        <Show when={badge()?.icon}>
          <Fa
            icon={badge()?.icon ?? "fa-question"}
            fixedWidth={props.iconOnly === true}
          />
          <Show when={!props.iconOnly}>
            <span
              class={cn(
                "min-w-0 truncate pl-[0.75em]",
                !props.alwaysShowText && "hidden lg:inline",
              )}
            >
              {badge()?.name}
            </span>
          </Show>
        </Show>
      </Balloon>
    </Show>
  );
}
