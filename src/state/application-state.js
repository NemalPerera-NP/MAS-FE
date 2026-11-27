export function createApplicationState() {
  return {
    messages: [],
    events: [],
    runId: null,
    generation: 0,
    refreshing: false,
  };
}
