const config = {
    type: 'app',
    name: 'child-tracker',
    title: 'Child Health Tracker',

    entryPoints: {
        app: './src/App.jsx',
    },

    // Add PWA configuration
    pwa: {
        enabled: true,
        caching: {
        patternsToOmit: [/^\/api\//], // Don't cache API calls
        }
    },
    
    // Ensure manifest is included
    manifest: {
        name: 'Child Health Tracker',
        short_name: 'Child Tracker',
        description: 'Track child health records',
        theme_color: '#147cd7',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
        {
            src: 'icon.png',
            sizes: '192x192',
            type: 'image/png'
        }
        ]
    }
}

module.exports = config
