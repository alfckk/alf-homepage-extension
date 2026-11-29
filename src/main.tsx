import { render } from 'preact';
import { App } from './components/App';
import { initStore } from './store';
import './styles/global.css';

void initStore().then(() => render(<App />, document.getElementById('app')!));
