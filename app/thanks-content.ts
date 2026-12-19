// The texts of the thank-you pages after a form, from texts/thanks.yml (one set per form). The state a page reads, the buttons' addresses
// and the types are in app/thanks-texts.ts (that file has no texts, so a test can read it without the build).
import { thanks as T } from '~/texts.generated'
import type { ThanksForm, ThanksTexts } from '~/thanks-texts'

export const THANKS: Record<ThanksForm, ThanksTexts> = {
  'sheet-music': {
    title: T.sheetMusicTitle,
    description: T.sheetMusicDescription,
    heading: T.sheetMusicHeading,
    accent: T.sheetMusicAccent,
    confirmation: T.sheetMusicConfirmation,
    confirmationWithTrack: T.sheetMusicConfirmationWithTrack,
    whatNow: T.sheetMusicWhatNow,
    nextStep: T.sheetMusicNextStep,
    delayed: T.sheetMusicDelayed,
    directHeading: T.sheetMusicDirectHeading,
    directText: T.sheetMusicDirectText,
    directButton: T.sheetMusicDirectButton,
  },
  contact: {
    title: T.contactTitle,
    description: T.contactDescription,
    heading: T.contactHeading,
    accent: T.contactAccent,
    confirmation: T.contactConfirmation,
    whatNow: T.contactWhatNow,
    nextStep: T.contactNextStep,
    delayed: T.contactDelayed,
    newsletterLine: T.contactNewsletterLine,
    directHeading: T.contactDirectHeading,
    directText: T.contactDirectText,
    directButton: T.contactDirectButton,
  },
  newsletter: {
    title: T.newsletterTitle,
    description: T.newsletterDescription,
    heading: T.newsletterHeading,
    accent: T.newsletterAccent,
    confirmation: T.newsletterConfirmation,
    whatNow: T.newsletterWhatNow,
    nextStep: T.newsletterNextStep,
    delayed: T.newsletterDelayed,
    directHeading: T.newsletterDirectHeading,
    directText: T.newsletterDirectText,
    directButton: T.newsletterDirectButton,
  },
}
