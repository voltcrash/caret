import { createSignal, type Signal } from "solid-js";
import { createAppSignal } from "../../app/state";

type OriginalSetter<T> = (value: T | ((prev: T) => T)) => void;

type SetterFn<T> = (
  originalSetter: OriginalSetter<T>,
  ...args: never[]
) => void;

type SetterArgs<T, S extends SetterFn<T>> = S extends (
  orig: OriginalSetter<T>,
  ...args: infer A
) => void
  ? A
  : never;

type SettersMap<T> = Record<string, SetterFn<T>>;

type MappedSetters<T, S extends SettersMap<T>> = {
  [K in keyof S]: (...args: SetterArgs<T, S[K]>) => void;
} & {
  set: OriginalSetter<T>;
};

// Curried so TypeScript infers T from defaultValue and S from the setters map.
export function createSignalWithSetters<T>(
  defaultValue: T,
  signal: (value: T) => Signal<T> = createSignal,
) {
  return function <S extends SettersMap<T>>(
    setters: S,
  ): [() => T, MappedSetters<T, S>] {
    const [get, _set] = signal(defaultValue);
    const mapped = Object.fromEntries(
      Object.entries(setters).map(([key, setter]) => [
        key,
        (...args: never[]) => setter(_set, ...args),
      ]),
    ) as unknown as MappedSetters<T, S>;
    return [get, { ...mapped, set: _set }];
  };
}

export function createAppSignalWithSetters<T>(
  defaultValue: T,
): <S extends SettersMap<T>>(setters: S) => [() => T, MappedSetters<T, S>] {
  return createSignalWithSetters<T>(defaultValue, createAppSignal);
}
