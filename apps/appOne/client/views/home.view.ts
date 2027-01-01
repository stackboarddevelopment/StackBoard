async function createHomeView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container';
  container.setAttribute('data-ref', 'home-layout');
  return container;
}

export {
  createHomeView
};
