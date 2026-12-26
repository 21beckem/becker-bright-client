import { render } from 'solid-js/web';
import { App } from './App';
import { enableRemoteNavigation } from './remoteNavigation';
import './styles.css';
import './light/bb-light.css';
import { config } from './config';

// Glass appearance belongs to the theme even when the light engine is off.
document.documentElement.dataset.lightTranslucent = config.light.translucent;
enableRemoteNavigation();
render(() => <App />, document.getElementById('root')!);
