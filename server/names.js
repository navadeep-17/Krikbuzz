export function normalizeName(name) {
  return name
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .trim();
}
export function publicName(user) {
  return user.name_approved === true ? user.name : 'Cricket fan';
}
export async function approveName(name, ai) {
  const clean = normalizeName(name);
  if (clean.length < 2 || clean.length > 40 || /[\p{Cc}<>]/u.test(clean))
    throw Object.assign(Error('Choose a display name with 2–40 printable characters.'), {
      status: 400,
      expose: true,
    });
  let allowed;
  try {
    allowed = ai.moderateName ? await ai.moderateName(clean) : await ai.moderate(clean);
  } catch {
    throw Object.assign(Error('Name moderation is temporarily unavailable. Please retry.'), {
      status: 503,
      expose: true,
    });
  }
  if (allowed !== true)
    throw Object.assign(Error('Please choose a respectful display name.'), {
      status: 422,
      expose: true,
    });
  return clean;
}
