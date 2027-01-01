// Shared by operator provisioning, the campus API and the browser demo.
import { check } from './domain.js'

export function verifiedContact(input) {
  const channels = input?.channels
  check(Array.isArray(channels) && channels.length === new Set(channels).size &&
    channels.every(c => ['email', 'sms', 'whatsapp'].includes(c)), 'List the verified contact channels.')
  if (!channels.length) return { channels: [] }
  const { verifiedAt, consentAt, email, phone } = input
  check([verifiedAt, consentAt].every(t => typeof t === 'string' && Date.parse(t) <= Date.now()),
    'Record contact verification and permission before enabling a channel.')
  const contact = { channels, verifiedAt, consentAt }
  if (channels.includes('email')) {
    check(typeof email === 'string' && email.length <= 254 &&
      /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email), 'Invalid verified guardian email.')
    contact.email = email
  }
  if (channels.some(c => c !== 'email')) {
    check(typeof phone === 'string' && /^\+[1-9]\d{7,14}$/.test(phone), 'Enter one E.164 phone number.')
    contact.phone = phone
  }
  return contact
}
