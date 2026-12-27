const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Only call with paths read from the authorized file and its stored versions. */
export const deletionObjectPaths = (projectId: string, values: unknown[]): string[] => {
  if (!UUID.test(projectId)) throw new Error('path_mismatch');
  return Array.from(new Set(values.map(value => {
    const raw = String(value || '');
    if (!raw) return '';
    const path = raw.startsWith('project-files/') ? raw.slice('project-files/'.length) : raw;
    const parts = path.split('/');
    // The first segment records the storage owner at upload time, not the
    // current client. Reassigning a project deliberately does not move objects.
    if (parts.length < 5 || !UUID.test(parts[0]) || parts[1] !== 'projects'
      || parts[2] !== projectId || parts.some(part => !part || part.includes('..'))
      || path.includes('\\') || /%(?:2e|2f|5c)/i.test(path)) {
      throw new Error('path_mismatch');
    }
    return path;
  }).filter(Boolean)));
};
