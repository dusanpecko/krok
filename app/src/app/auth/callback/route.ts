import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { completeConfirmation, type ConfirmResult } from '@/lib/clergy-forms/confirm'
import { CONFIRM_COOKIE, confirmReturnPath, openIntent, type ConfirmIntent } from '@/lib/clergy-forms/server'
import { formHref } from '@/lib/clergy-forms/types'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const redirect = searchParams.get('redirect')

  // návrat z „Potvrdiť cez Google“ (tlačivá pre kňazov, 083) – len ak sedí aj adresa návratu
  const intent = openIntent((await cookies()).get(CONFIRM_COOKIE)?.value)
  if (intent && redirect === confirmReturnPath(intent)) {
    const result = await confirmReturn(intent, code, origin)
    const res = NextResponse.redirect(`${origin}${formHref(intent.slug)}?potvrdenie=${result}`)
    res.cookies.delete({ name: CONFIRM_COOKIE, path: '/auth' })
    return res
  }

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      // O cieli rozhodne /auth/post-login podľa role (admin vs darca).
      const to = redirect && redirect.startsWith('/') && !redirect.startsWith('//')
        ? `?to=${encodeURIComponent(redirect)}`
        : ''
      return NextResponse.redirect(`${origin}/auth/post-login${to}`)
    }
  }

  return NextResponse.redirect(`${origin}/prihlasenie?error=auth`)
}

/** Nová session sa do prehliadača zapíše len pri tom istom používateľovi – iný účet kňaza neodhlási. */
async function confirmReturn(intent: ConfirmIntent, code: string | null, origin: string): Promise<ConfirmResult> {
  if (!code) return 'zrusene'
  const store = await cookies()
  let pending: { name: string; value: string; options: CookieOptions }[] = []
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => store.getAll(), setAll: (list) => void (pending = [...pending, ...list]) },
  })
  const { data, error } = await supabase.auth.exchangeCodeForSession(code)
  if (error || !data.session || !data.user) return 'zrusene'
  if (data.user.id !== intent.user) {
    await supabase.auth.signOut({ scope: 'local' })
    return 'ucet'
  }
  for (const c of pending) store.set(c.name, c.value, c.options)
  return completeConfirmation(intent, data.session, data.user, origin)
}
