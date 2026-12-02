import { roundTo2 } from "./numbers";

export const MILISECONDS_IN_HOUR = 3600000;
export const MILLISECONDS_IN_DAY = 86400000;

export function getStartOfDayTimestamp(
  timestamp: number,
  offsetMilis = 0,
): number {
  return timestamp - ((timestamp - offsetMilis) % MILLISECONDS_IN_DAY);
}

export function getCurrentDayTimestamp(hourOffset = 0): number {
  const offsetMilis = hourOffset * MILISECONDS_IN_HOUR;
  const currentTime = Date.now();
  return getStartOfDayTimestamp(currentTime, offsetMilis);
}

export function isYesterday(timestamp: number, hourOffset = 0): boolean {
  const offsetMilis = hourOffset * MILISECONDS_IN_HOUR;
  const yesterday = getStartOfDayTimestamp(
    Date.now() - MILLISECONDS_IN_DAY,
    offsetMilis,
  );
  const date = getStartOfDayTimestamp(timestamp, offsetMilis);

  return yesterday === date;
}

export function isToday(timestamp: number, hourOffset = 0): boolean {
  const offsetMilis = hourOffset * MILISECONDS_IN_HOUR;
  const today = getStartOfDayTimestamp(Date.now(), offsetMilis);
  const date = getStartOfDayTimestamp(timestamp, offsetMilis);

  return today === date;
}

export function getStartOfWeekTimestamp(timestamp: number): number {
  const date = new Date(getStartOfDayTimestamp(timestamp));

  const monday = date.getUTCDate() - (date.getUTCDay() || 7) + 1;
  date.setUTCDate(monday);

  return getStartOfDayTimestamp(date.getTime());
}

export function getCurrentWeekTimestamp(): number {
  const currentTime = Date.now();
  return getStartOfWeekTimestamp(currentTime);
}

export function secondsToString(
  sec: number,
  alwaysShowMinutes = false,
  alwaysShowHours = false,
  delimiter: ":" | "text" = ":",
  showSeconds = true,
  showDays = false,
): string {
  sec = roundTo2(Math.abs(sec));
  let days = 0;
  let hours;
  if (showDays) {
    days = Math.floor(sec / 86400);
    hours = Math.floor((sec % 86400) / 3600);
  } else {
    hours = Math.floor(sec / 3600);
  }
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = roundTo2((sec % 3600) % 60);

  const includeHours =
    hours > 0 || alwaysShowHours || (days > 0 && delimiter === ":");
  const includeMinutes = minutes > 0 || includeHours || alwaysShowMinutes;

  let daysString;
  let hoursString;
  let minutesString;
  let secondsString;

  if (showDays) {
    days < 10 && delimiter !== "text"
      ? (daysString = `0${days}`)
      : (daysString = days);
  }
  hours < 10 && delimiter !== "text"
    ? (hoursString = `0${hours}`)
    : (hoursString = hours);
  minutes < 10 && delimiter !== "text"
    ? (minutesString = `0${minutes}`)
    : (minutesString = minutes);
  seconds < 10 && includeMinutes && delimiter !== "text"
    ? (secondsString = `0${seconds}`)
    : (secondsString = seconds);

  let ret = "";
  if (days > 0 && showDays) {
    ret += daysString;
    if (delimiter === "text") {
      if (days === 1) {
        ret += " day ";
      } else {
        ret += " days ";
      }
    } else {
      ret += delimiter;
    }
  }
  if (includeHours) {
    ret += hoursString;
    if (delimiter === "text") {
      if (hours === 1) {
        ret += " hour ";
      } else {
        ret += " hours ";
      }
    } else {
      ret += delimiter;
    }
  }
  if (includeMinutes) {
    ret += minutesString;
    if (delimiter === "text") {
      if (minutes === 1) {
        ret += " minute ";
      } else {
        ret += " minutes ";
      }
    } else if (showSeconds) {
      ret += delimiter;
    }
  }
  if (showSeconds) {
    ret += secondsString;
    if (delimiter === "text") {
      if (seconds === 1) {
        ret += " second";
      } else {
        ret += " seconds";
      }
    }
  }
  if (
    days === 0 &&
    hours === 0 &&
    minutes === 0 &&
    !showSeconds &&
    delimiter === "text"
  ) {
    ret = "less than 1 minute";
  }
  return ret.trim();
}
