// Whether the line 'Je bent ook aangemeld voor de nieuwsbrief' may be shown after sending the contact form: only if the visitor ticked the
// box AND the Worker says that Brevo has accepted the sign-up. A sign-up that the visitor did not ask for is never claimed, whatever the
// answer says (the real Worker never answers true without the box; this keeps the page right when it does).
export const newsletterLineShown = (ticked: boolean, subscribed: boolean): boolean =>
  ticked === true && subscribed === true
