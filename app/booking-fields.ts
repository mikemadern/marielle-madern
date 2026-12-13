// The six optional fields of a booking in the contact form. `key` is the name in the request to /api/contact (worker/texts.mjs,
// BOOKING_FIELDS); `max` is the maximum of the Worker (worker/contact.mjs: 200 for playTimes, otherwise 100). The label and the
// help line of each field are in texts/contact.yml.
import { contact as T } from '~/texts.generated'

export const BOOKING_FIELDS = [
  { key: 'dateTime', label: T.dateTimeLabel, help: T.dateTimeHelp, max: 100 },
  { key: 'place', label: T.placeLabel, help: T.placeHelp, max: 100 },
  { key: 'occasion', label: T.occasionLabel, help: T.occasionHelp, max: 100 },
  { key: 'audience', label: T.audienceLabel, help: T.audienceHelp, max: 100 },
  { key: 'playTimes', label: T.playTimesLabel, help: T.playTimesHelp, max: 200 },
  { key: 'budget', label: T.budgetLabel, help: T.budgetHelp, max: 100 },
] as const
