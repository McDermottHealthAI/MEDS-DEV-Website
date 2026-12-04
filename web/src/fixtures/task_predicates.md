| Predicate            | Matches                      | Role    |
| -------------------- | ---------------------------- | ------- |
| `icu_admission`      | dataset-specific (`???`)     | trigger |
| `icu_discharge`      | dataset-specific (`???`)     |         |
| `death`              | code matching `MEDS_DEATH.*` | label   |
| `discharge_or_death` | `icu_discharge` or `death`   |         |
