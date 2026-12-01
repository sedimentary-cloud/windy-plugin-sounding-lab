import type { ExternalPluginConfig } from '@windy/interfaces';

// GOTCHA: Windy extracts this object with a regex + eval. Never put curly
// braces into comments or strings inside this object.

const config: ExternalPluginConfig = {
    name: 'windy-plugin-sounding-lab',
    version: '1.0.2',
    title: 'Sounding Lab 探空台',
    icon: '🌡️',
    description:
        'Skew-T and hodograph for any point on the map, with CAPE, CIN, bulk shear, SRH and storm motion.',
    author: 'SedimentaryCloud',
    repository: 'https://github.com/sedimentary-cloud/windy-plugin-sounding-lab',

    // Unlisted: not shown in the Windy gallery, installable only via the share URL.
    private: true,

    desktopUI: 'rhpane',
    mobileUI: 'fullscreen',
    desktopWidth: 520,

    // Installed users can open https://www.windy.com/plugin/sounding-lab/50/14
    routerPath: '/sounding-lab/:lat?/:lon?',

    // Right-click on the map offers this plugin and passes the clicked point
    addToContextmenu: true,

    // While the plugin is open, map clicks move the sounding
    listenToSingleclick: true,
};

export default config;
