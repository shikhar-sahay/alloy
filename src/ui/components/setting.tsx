import type { ReactNode } from 'react';

interface SettingProps {
  title: string;
  detail?: string;
  children?: ReactNode;
}

export function Setting({ title, detail, children }: SettingProps) {
  return (
    <li className="setting">
      <div className="setting-text">
        <h3>{title}</h3>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </li>
  );
}
