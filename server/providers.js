import { createTransport } from 'nodemailer'
import { check } from './domain.js'
import { environment } from './store.js'

// Attendance stays behind the authenticated guardian portal. A low attendance alert
// names the student and nothing else. Rates, dates, roll numbers and sign-in tokens
// are never sent through external channels. Summaries carry no name at all.
export function invitation(origin, { kind, name } = {}) {
  if (kind === 'threshold') return {
    subject: 'JNTUH · Attendance notice',
    text: 'Dear Parent/Guardian, the attendance of ' + name + ' is currently below the level required by the ' +
      'university. Kindly sign in to the JNTUH guardian portal to review the attendance record and acknowledge ' +
      'this notice: ' + origin + ' . This is an automated message from the department.'
  }
  return {
    subject: 'JNTUH · Guardian portal update',
    text: 'A message is available in the JNTUH guardian portal. Sign in to review and acknowledge it at ' + origin
  }
}

function twilio({ TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: secret }) {
  check(/^AC[a-f\d]{32}$/i.test(sid) && secret, 'Missing phone configuration.')
  return { sid, authorization: 'Basic ' + Buffer.from(sid + ':' + secret).toString('base64') }
}

// Asks Twilio whether a WhatsApp message arrived and was opened. Asking, instead of
// receiving callbacks, means the campus server needs no public address. "read" is only
// reported when the guardian has read receipts switched on.
export async function checkMessage(receipt, config = process.env) {
  check(environment(config) === 'campus' && config.DELIVERY_ENABLED === 'true', 'Delivery is disabled.')
  check(/^(?:SM|MM)[a-f\d]{32}$/i.test(receipt), 'Unknown receipt.')
  const { sid, authorization } = twilio(config)
  const response = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages/' + receipt + '.json', {
    redirect: 'error', headers: { Authorization: authorization }, signal: AbortSignal.timeout(15000)
  })
  check(response.ok, 'Provider rejected this request.')
  const { status, date_updated: updated } = await response.json()
  const at = Date.parse(updated)
  return { status, at: new Date(Number.isFinite(at) ? at : Date.now()).toISOString() }
}

export async function sendMessage(channel, contact, notice, config = process.env) {
  check(environment(config) === 'campus' && config.DELIVERY_ENABLED === 'true',
    'Delivery is disabled.')
  check(contact?.channels.includes(channel) && contact.consentAt && contact.verifiedAt, 'Channel unavailable.')
  const { subject, text } = invitation(config.CAMPUS_ORIGIN, notice)
  if (channel === 'email') {
    const { SMTP_HOST, SMTP_PORT = '587', SMTP_FROM, SMTP_USER, SMTP_PASSWORD } = config
    check(SMTP_HOST && SMTP_FROM && contact.email, 'Missing email configuration.')
    const smtp = createTransport({
      host: SMTP_HOST, port: Number(SMTP_PORT), secure: SMTP_PORT === '465', requireTLS: true,
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
      disableFileAccess: true, disableUrlAccess: true,
      ...(SMTP_USER && { auth: { user: SMTP_USER, pass: SMTP_PASSWORD } })
    })
    try {
      const receipt = await smtp.sendMail({ from: SMTP_FROM, to: contact.email, subject, text })
      check(receipt.accepted?.length === 1, 'SMTP did not accept this message.')
      return receipt.messageId
    } finally {
      smtp.close()
    }
  }
  const { sid, authorization } = twilio(config)
  check(contact.phone, 'Missing phone number.')
  const form = new URLSearchParams()
  if (channel === 'whatsapp') {
    // Outbound WhatsApp notifications use pre-approved static templates.
    const template = config.TWILIO_WHATSAPP_ALERT_CONTENT_SID
    check(notice?.kind === 'threshold', 'WhatsApp carries low attendance alerts only.')
    check(template && config.TWILIO_WHATSAPP_FROM, 'Configure approved WhatsApp templates.')
    form.set('ContentSid', template)
    form.set('ContentVariables', JSON.stringify({ 1: notice.name }))
    form.set('From', 'whatsapp:' + config.TWILIO_WHATSAPP_FROM)
    form.set('To', 'whatsapp:' + contact.phone)
  } else {
    check(channel === 'sms' && config.TWILIO_SMS_FROM, 'Configure an SMS sender.')
    form.set('To', contact.phone)
    form.set('From', config.TWILIO_SMS_FROM)
    form.set('Body', text)
  }
  const response = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json', {
    method: 'POST', redirect: 'error', body: form,
    headers: { Authorization: authorization },
    signal: AbortSignal.timeout(15000)
  })
  check(response.ok, 'Provider rejected this request.')
  const receipt = await response.json()
  check(receipt.sid && !['failed', 'undelivered', 'canceled'].includes(receipt.status),
    'Provider did not accept this message.')
  return receipt.sid
}
