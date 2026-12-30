// The page where someone starts an incident. It asks the voice agent to phone them (POST /v1/calls in shared/API.md).

const API = import.meta.env.VITE_AGENT_API_URL || 'http://localhost:8000'

const form = document.getElementById('trigger') as HTMLFormElement
const button = form.querySelector('button')!
const failure = document.getElementById('failure')!
const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement

/** Which box an error belongs to, and what to say. The agent decides; this only explains. */
const PROBLEMS: Record<string, { box?: string; text: string }> = {
  invalid_phone: { box: 'phone', text: 'Enter the full number with + and the country code, such as +1 202 555 0123.' },
  country_not_allowed: { box: 'phone', text: "We can't call that country. Try a number from another country." },
  bad_access_code: { box: 'access_code', text: "That access code isn't right. You'll find it in the submission notes." },
  consent_required: { box: 'consent', text: 'Tick this box so we can call you.' },
  call_limit_reached: { text: 'The call limit is reached for now. Please try again later.' },
  drone_unavailable: { text: 'Every drone is busy with another call. Please try again in a few minutes.' },
}

function problem(code: string): void {
  const { box, text } = PROBLEMS[code] ?? { text: "Something went wrong and the call didn't start. Please try again." }
  const place = box ? document.getElementById(`${box}-problem`)! : failure
  place.textContent = text
  if (box) {
    input(box).setAttribute('aria-invalid', 'true')
    input(box).focus()
  }
}

function clearProblems(): void {
  form.querySelectorAll('.problem').forEach((place) => { place.textContent = '' })
  form.querySelectorAll('[aria-invalid]').forEach((box) => box.removeAttribute('aria-invalid'))
}

/** People write numbers with spaces, dashes and brackets. The agent wants only + and digits. */
export const cleanPhone = (text: string): string => text.replace(/[\s().-]/g, '').replace(/^00/, '+')

async function start(): Promise<void> {
  clearProblems()
  const phone = cleanPhone(input('phone').value)
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) return problem('invalid_phone')
  if (!input('access_code').value.trim()) return problem('bad_access_code')
  if (!input('consent').checked) return problem('consent_required')

  button.disabled = true
  button.textContent = 'Calling you'
  try {
    const answer = await fetch(`${API}/v1/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        access_code: input('access_code').value.trim(),
        consent: true,
        scenario: (form.elements.namedItem('scenario') as RadioNodeList).value,
      }),
    })
    const body = await answer.json()
    if (!answer.ok) return problem(body.error?.code ?? '')
    // After the #, so the token isn't sent to any server. Changing it reloads the page into the live view.
    location.hash = new URLSearchParams({ session: body.session_id, token: body.view_token }).toString()
  } catch {
    failure.textContent = "Can't reach the phone service. Check your connection and try again."
  } finally {
    button.disabled = false
    button.textContent = 'Trigger alarm'
  }
}

export function showTrigger(): void {
  form.hidden = false
  form.onsubmit = (event) => {
    event.preventDefault()
    void start()
  }
}
