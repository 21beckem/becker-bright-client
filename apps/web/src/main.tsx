import { render } from 'solid-js/web';
import { App } from './App';
import { enableRemoteNavigation } from './remoteNavigation';
import './styles.css';
import './light/bb-light.css';

enableRemoteNavigation();
render(() => <App />, document.getElementById('root')!);
