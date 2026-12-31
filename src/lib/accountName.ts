/** An account named after its email address is known by the part before the @. */
export function shortName(name: string): string {
  const at = name.lastIndexOf("@");
  return at > 0 ? name.slice(0, at) : name;
}

/** The line under the name, without what the name says already. */
export function secondLine(name: string, email: string | null | undefined): string | null {
  if (!email) return name.lastIndexOf("@") > 0 ? name.slice(name.lastIndexOf("@")) : null;
  return email === name ? email.slice(email.lastIndexOf("@")) : email;
}
