import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { AlloyContext, connect, useAlloyValue } from './store.ts';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

function Provider({ children }: { children: ReactNode }) {
  return <AlloyContext value={useAlloyValue()}>{children}</AlloyContext>;
}

export async function mount(view: ReactNode): Promise<void> {
  await connect();
  const root = document.getElementById('root');
  if (!root) return;
  createRoot(root).render(
    <StrictMode>
      <Provider>{view}</Provider>
    </StrictMode>,
  );
}
