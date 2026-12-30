// Test-only BaseNative token comparison. Apply only to the isolated fixture.
export async function applySignupSpacing(variant) {
  const form = document.querySelector('form#lead[action="/api/lead"]');
  const token = variant === 'A' ? '--spacing-6' : variant === 'B' ? '--spacing-8' : null;
  if (!form || !token || !getComputedStyle(form).getPropertyValue(token).trim())
    throw Error('Missing BaseNative signup spacing');
  await document.fonts.ready;
  form.style.marginBlockStart = 'var(' + token + ')';
  await Promise.all(form.getAnimations().filter(a => a.transitionProperty?.startsWith('margin')).map(a => a.finished));
  window.scrollTo({ top: 0, behavior: 'instant' });
}
