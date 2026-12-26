import { mount } from '../ui/mount.tsx';
import { Floating } from './Floating.tsx';

void mount(<Floating tabId={Number(new URLSearchParams(location.search).get('tab') ?? -1)} />);
