import { ConsolePlatformMark } from "./ConsolePlatformMark";
import {
  consoles,
  gameStatuses,
  type ConsoleMembership,
} from "../../services/consoleArchive";

export function ConsolePlatformFields({
  value,
  onChange,
  disabled,
}: {
  value: ConsoleMembership;
  onChange: (value: ConsoleMembership) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="console-platform-fields" disabled={disabled}>
      <legend>Personal platforms</legend>
      {consoles.map(({ id, label, slot }) => (
        <label key={id} data-assigned={value[slot] !== null}>
          <span>
            <ConsolePlatformMark platform={id} />{" "}
            <span aria-hidden="true">{label}</span>
          </span>
          <select
            aria-label={label + " status"}
            value={value[slot] ?? ""}
            onChange={(event) =>
              onChange({
                ...value,
                [slot]:
                  gameStatuses.find(
                    (status) => status === event.target.value,
                  ) ?? null,
              })
            }
          >
            <option value="">Not selected</option>
            {gameStatuses.map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
        </label>
      ))}
    </fieldset>
  );
}
