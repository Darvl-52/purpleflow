type ProjectPath = { path: string; root?: string };

/** Точный путь проекта важнее ссылки на общий корень другого проекта. */
export function indexProjects<T extends ProjectPath>(projects: T[]) {
  const index = new Map(projects.map((project) => [project.path, project]));
  for (const project of projects) {
    if (project.root && !index.has(project.root)) index.set(project.root, project);
  }
  return index;
}

const changes = new EventTarget();

export const notifyProjectSaved = () => changes.dispatchEvent(new Event('saved'));

export function onProjectSaved(listener: () => void) {
  changes.addEventListener('saved', listener);
  return () => changes.removeEventListener('saved', listener);
}
