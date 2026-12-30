# Context

The ubiquitous language for ephira. When code, an issue title, a test name or a commit message names one of these concepts, it uses the word defined here.

This file is maintained lazily: terms are added when a design decision actually resolves one, not upfront. See `docs/agents/domain.md` for how the engineering skills consume it.

## Core terms

**Day**: a calendar date the user has logged something against, stored in the `days` table and keyed by a unique `date` string. A Day exists only once something is logged for it.

**Logged Day**: the whole of what the user has recorded for one Day: flow, notes, cycle start/end markers, intercourse, and the Moods, Symptoms and Medications selected. This is the unit the app loads and saves as one snapshot. It is a view over several tables, not a table itself. Saving a Day whose flow or cycle markers changed refreshes the forecast and its reminders (`stores/flow-changed.ts`), on whatever screen it is saved. Pregnancy mode has its own, the **Logged Pregnancy Day**: kicks, notes, and the Moods and Symptoms selected on one date, stored as one row of `pregnancy_days` and saved by `db/pregnancyDay.ts`. It is not the pregnancy day that Gestational Age counts.

**Section**: one loggable area of a Logged Day, as presented in the day view: Flow, Moods, Symptoms, Medications, Birth Control, Intercourse, Notes, and in pregnancy mode Kicks and Appointments. Sections are a property of what can be logged, not of which tracking mode is active; each mode renders its own subset. One Section is expanded at a time, and which one is local to the view showing it. The names live in `constants/Sections.ts`.

**Selected Date**: which date the day view is showing. Shared, because the calendar picks it and the day view reads it. Only the date is shared: the Selected Date is not a Logged Day, and the day's contents belong to whatever is displaying them. It is Today when the calendar opens. It follows Today to a new day only when it was Today as it was selected and the day changed while the user was away from the app; midnight passing with the app open does not move it, because the user may be logging.

**Today**: the current calendar date in local time, the reference day for the phase, the Cycle day, the forecast and Gestational Age. It has one source, `services/today.ts`, which components read through `hooks/useToday.ts`, so an app left open or in the background moves to a new day everywhere at once. Code that acts at a moment, such as a save, reads the clock then.

**Catalogue**: the set of Moods, Symptoms or Medications a user can choose from. Distinct from the entries that reference them. The Catalogue is edited rarely, in settings, while entries are written constantly, while logging. `moods`, `symptoms` and `medications` are Catalogue tables. It is read once and held; whoever edits it says so explicitly. Birth control is a Medication row distinguished by its `type`, and the day view offers it as its own Section.

**Entry**: a single recorded selection joining a Day to a Catalogue item: `mood_entries`, `symptom_entries`, `medication_entries`. An Entry may carry its own detail, such as a Medication's `time_taken`.

**Cycle**: a run of consecutive Days with flow, bounded either by the `is_cycle_start` / `is_cycle_end` markers the user sets or by gaps between logged flow. There is exactly one definition of how flow groups into Cycles, and it lives in `services/cyclePredictionLogic.ts`. Days with no flow are not part of a Cycle and do not bridge two of them. A Cycle counts towards prediction only once it reaches `MIN_CONSECUTIVE_DAYS`, and that same count is what gates predictions everywhere they are gated.

**Prediction**: a forecast of a future Day with flow, carrying a confidence. Predictions are derived, never authored. Whether they are shown takes two answers. The stored Prediction choice (`cyclePredictions`) records only what the user set: it is on until they turn it off, and data never writes it. Up to 1.4.0 data did, so the first launch of a later version turns a stored "off" back on, once, when too few Cycles are logged (`services/predictionAvailability.ts`). A user can have chosen that "off" themselves, so the app says what it did. Prediction Availability gates what there is to show: below `MIN_CYCLES_FOR_PREDICTION` complete Cycles, `refreshPredictions` forecasts nothing, so no screen draws a Prediction. Once the Cycles exist, Predictions appear unless the user turned them off. The choice gates more than drawing: while it is off, `refreshPredictions` makes no forecast, writes no Prediction Snapshot and clears the scheduled reminders, whichever screen calls it. Snapshots already made stay, because accuracy is measured from them.

**Prediction Snapshot**: a record of what was predicted, and when, kept so that accuracy can be measured after the fact. Identified by `(prediction_made_date, predicted_date)`. Its purpose is a time series: overwriting history would make the accuracy metric measure something else. `(prediction_made_date, predicted_date)` is a unique index, so that identity is enforced by the schema rather than by the code that writes it. Within a single day the stored generation is reconciled to what is currently forecast: confidence updates in place, and a date no longer forecast is retracted. Once a Snapshot's outcome has been measured it is never retracted and its outcome is never rewritten, because that is the history the metric reads.

**Marked Dates**: the value handed to the calendar describing how each date should be drawn. Cycle mode encodes runs, with start and end caps, adjacency to neighbouring days, and confidence-scaled opacity for Prediction overlays. Pregnancy mode encodes point events. Both modes produce the same value type; they do not share the rules for building it.

**Tracking Mode**: which of the two experiences the app is presenting, cycle or pregnancy. Durably a setting; expressed at runtime as which route group is mounted. Pregnancy mode forecasts no period: there `refreshPredictions` does what it does with Predictions turned off, and opening the mode's tabs runs it.

**Gestational Age**: the derived view of a pregnancy: given a stored start date, an offset and a reference day, it yields the pregnancy day, week, completed weeks and days, trimester, due date and progress. Derived, never stored. Weeks are counted two ways, one apart: day 73 is 10 completed weeks and 3 days, which is what setup asks for and Home prints, and it falls in week 11, which the ring, baby size, trimester and week content go by. The inverse mapping, from each setup answer back to a start date and offset, belongs to the same module. The week is not capped at 40, because a pregnancy can run past its due date; accessors that need a bounded week, such as baby size and week content, clamp for themselves. Progress and days remaining are bounded, since neither means anything past full term.

**Selected Filters**: which filters the calendar is drawing, as one list. Flow comes first, a name whose Catalogue item is gone is not in it, and the list the store holds and the list on disk are the same list. Changing it is one operation, in `db/selectedFilters.ts`, because four screens each used to change it their own way and three of them wrote the list from before the change. The Prediction filter is named there too. A new install starts with Flow, Any Birth Control and the Prediction filter, so its calendar draws Predictions once there are any; the default is written down at first launch, and later only in place of a list that is missing or not valid. The legend names every Selected Filter, whether or not there is anything to draw for it yet.

**Prediction Availability**: whether the logged Cycles support predicting, counted through the one definition of a Cycle, together with what the user is told about it. Derived, and read only; what it gates is under Prediction.

**Flow Ring**: the home screen's month ring. Given the Days and a reference day it yields the Days in that month with flow, how full the ring is against `MAX_FLOW_LENGTH`, where the marker for the reference day sits, and the gradient stops. Derived, and dated by the local calendar day: formatting a locally built month bound as UTC shifted the whole window by a day anywhere east of Greenwich.

**Pregnancy Anchor**: what is stored for a pregnancy, being a start date and a gestation offset. Everything else about a pregnancy is derived from it and a reference day. There is one reading of it, which validates the offset and has a default on record; the range it may take is the range setup accepts, so the two cannot disagree.

**Authentication Choice**: how the app is locked, being a mode and, for a password, a credential. The two move together or not at all. The credential is derived and written before the mode, so a failure part-way leaves the previous choice intact rather than a mode with no credential behind it.

## Terms we avoid

**`Mood`, `Symptom`, `Medication` as UI state.** These names belong to the Catalogue entities in `db/schema.ts`. `constants/Interfaces.ts` used them for selection state as well, so `Mood` meant two different things depending on the import; those declarations are gone. Selection state is part of a Logged Day and is named accordingly.

**"Component", "service", "wrapper", "layer", "boundary".** Architecture discussion uses the vocabulary in `docs/agents/domain.md` and the `codebase-design` skill: module, interface, implementation, depth, seam, adapter, leverage, locality.

**"Period" as a synonym for Cycle.** `PeriodData` in `constants/Interfaces.ts` is a drawing instruction for the calendar, not a domain concept. Say Cycle for the domain, Marked Dates for the drawing.
