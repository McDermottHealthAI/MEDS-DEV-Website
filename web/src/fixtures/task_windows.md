| Window | From            | To                          | Requires                                          | Role                               |
| ------ | --------------- | --------------------------- | ------------------------------------------------- | ---------------------------------- |
| input  | start of record | trigger + 24h\]             |                                                   | input (prediction time at its end) |
| gap    | (trigger        | start + 48h\]               | `icu_admission`: none; `discharge_or_death`: none |                                    |
| target | (gap.end        | next `discharge_or_death`\] |                                                   | label: `death`                     |
