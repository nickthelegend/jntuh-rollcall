import { createTransport } from 'nodemailer'
import { check } from './domain.js'
import { environment } from './store.js'

// Attendance stays behind the authenticated guardian portal. No names, student
// IDs, report details or sign-in tokens are sent through external channels.
export function invitation(origin) {
  return {
    subject: 'JNTUH · Guardian portal update',
    text: 'A message is available in the JNTUH guardian portal. Sign in to review and acknowledge it at ' + origin
  }
}

export async function sendMessage(channel, contact, config = process.env) {
  check(environment(config) === 'campus' && config.DELIVERY_ENABLED === 'true',
    'Delivery is disabled.')
  check(contact?.channels.includes(channel) && contact.consentAt && contact.verifiedAt, 'Channel unavailable.')
  const { subject, text } = invitation(config.CAMPUS_ORIGIN)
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
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: secret } = config
  check(/^AC[a-f\d]{32}$/i.test(sid) && secret && contact.phone, 'Missing phone configuration.')
  const form = new URLSearchParams()
  if (channel === 'whatsapp') {
    // Outbound WhatsApp notifications use pre-approved static templates.
    const template = config.TWILIO_WHATSAPP_CONTENT_SID
    check(template && config.TWILIO_WHATSAPP_FROM, 'Configure approved WhatsApp templates.')
    form.set('ContentSid', template)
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
    headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + secret).toString('base64') },
    signal: AbortSignal.timeout(15000)
  })
  check(response.ok, 'Provider rejected this request.')
  const receipt = await response.json()
  check(receipt.sid && !['failed', 'undelivered', 'canceled'].includes(receipt.status),
    'Provider did not accept this message.')
  return receipt.sid
}
