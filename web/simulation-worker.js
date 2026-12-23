// The offline build injects a Blob URL for the worker belonging to this screen.
export function simulationWorker(path) {
  if (typeof TMO_WORKER_URL !== 'undefined') return new Worker(TMO_WORKER_URL);
  return new Worker(path, { type: 'module' });
}
