const HtmlWebPackPlugin = require("html-webpack-plugin");
const webpack = require("webpack");
const path = require("path");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const CopyPlugin = require("copy-webpack-plugin");
const isProd = process.env.NODE_ENV === 'production';
const loggingLevel = isProd ?  'silent' : 'info';
const siri_request_freq = isProd ? 30 : 15; // seconds
const defaultAPIKey = 'OBANYCUI'
const tracking_host_address = process.env.ALLOWED_HOST_ADDRESS ? 
  "https://" + process.env.ALLOWED_HOST_ADDRESS :
  'http://localhost:8081'

// Google Analytics tag, injected right after <head> in every page at build time.
// Empty (the default) means no tag, so local/dev builds don't report to either property.
const gaMeasurementId = process.env.GA_MEASUREMENT_ID ?? '';
if (gaMeasurementId && !/^G-[A-Z0-9]+$/.test(gaMeasurementId)) {
  throw new Error(`Invalid GA_MEASUREMENT_ID: ${gaMeasurementId}`);
}
// How long dismissing the survey banner lasts, in days. Accepts numbers joined by * and /
// so short durations stay readable (e.g. 5/24/60 for 5 minutes in QA). Blank means 2.
const betaBannerDismissExpr = (process.env.BETA_BANNER_DISMISS_DAYS || '2').trim();
if (!/^\d+(\.\d+)?(\s*[*/]\s*\d+(\.\d+)?)*$/.test(betaBannerDismissExpr)) {
  throw new Error(`Invalid BETA_BANNER_DISMISS_DAYS: ${betaBannerDismissExpr} (use a number, or numbers joined by * and / like 5/24/60)`);
}
const betaBannerDismissDays = betaBannerDismissExpr.match(/[*/]?\s*[\d.]+/g).reduce((result, term) => {
  const n = Number(term.replace(/[*/\s]/g, ''));
  return term.startsWith('/') ? result / n : result * n;
}, 1);
if (!(betaBannerDismissDays > 0 && Number.isFinite(betaBannerDismissDays))) {
  throw new Error(`BETA_BANNER_DISMISS_DAYS must be a positive number: ${betaBannerDismissExpr}`);
}
const gaTag = gaMeasurementId ? `<!-- Google tag (gtag.js) -->
    <script async src="https://www.googletagmanager.com/gtag/js?id=${gaMeasurementId}"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', '${gaMeasurementId}', { site_version: 'new' });
    </script>` : '';
const GA_MARKER = '<!-- GA_TAG_INJECTION_MARKER: replaced at build time by webpack.config.js -->';

// Environment variables setup using DefinePlugin
const envPlugin = new webpack.DefinePlugin({
  'process.env.TRACKING_HOST_ADDRESS': JSON.stringify(process.env.TRACKING_HOST_ADDRESS || tracking_host_address),
  'process.env.ALLOWED_HOST_ADDRESS': JSON.stringify(process.env.ALLOWED_HOST_ADDRESS || 'localhost'),
  'process.env.API_KEY': JSON.stringify(process.env.API_KEY || defaultAPIKey),
  'process.env.ENV_ADDRESS': JSON.stringify(cleanUpHostAddress(process.env.ENV_ADDRESS || 'app.dev.obanyc.com')),
  'process.env.VEHICLE_MONITORING_ENDPOINT': JSON.stringify(process.env.VEHICLE_MONITORING_ENDPOINT || `api/siri/vehicle-monitoring.json?`),
  'process.env.STOP_MONITORING_ENDPOINT': JSON.stringify(process.env.STOP_MONITORING_ENDPOINT || `/api/stop-for-id?`),
  'process.env.STOPS_ON_ROUTE_ENDPOINT': JSON.stringify(process.env.STOPS_ON_ROUTE_ENDPOINT || 'api/stops-on-route-for-direction?'),
  'process.env.LOGGINGLEVEL': JSON.stringify(process.env.LOGGINGLEVEL || loggingLevel),
  'process.env.ENABLE_GOOGLE_TRANSLATE': JSON.stringify(process.env.ENABLE_GOOGLE_TRANSLATE || true),
  'process.env.SIRI_REQUEST_FREQ': JSON.stringify(process.env.SIRI_REQUEST_FREQ || siri_request_freq),
  'process.env.CLASSIC_SITE_ADDRESS': JSON.stringify(process.env.CLASSIC_SITE_ADDRESS || 'https://bustime-classic.mta.info'),
  'process.env.BETA_BANNER_CHIP': JSON.stringify(process.env.BETA_BANNER_CHIP ?? ''),
  'process.env.BETA_BANNER_TEXT': JSON.stringify(process.env.BETA_BANNER_TEXT ?? 'The Spring 2026 Customers Count survey is live! Share your feedback here for a chance to win a $100 OMNY card.'),
  'process.env.BETA_BANNER_LINK': JSON.stringify(process.env.BETA_BANNER_LINK ?? 'https://nymta.qualtrics.com/jfe/form/SV_d4hYIpU9OS8pYI6?link=14'),
  'process.env.BETA_BANNER_DISMISS_DAYS': JSON.stringify(betaBannerDismissDays),
  'process.env.OVERIDE_SEARCH_ENDPOINT': JSON.stringify(process.env.OVERIDE_SEARCH_ENDPOINT || ''),
  'process.env.SIRI_OVERRIDE': JSON.stringify(process.env.SIRI_OVERRIDE || ''),
  'process.env.SIRI_OVERRIDE_STOP': JSON.stringify(process.env.SIRI_OVERRIDE_STOP || ''),
  'process.env.OVERRIDE_ALL_VEHICLE_DETOUR_STATUS_TRUE': JSON.stringify(process.env.OVERRIDE_ALL_VEHICLE_DETOUR_STATUS_TRUE === 'true' || 'false'),
  'process.env.ALTERNATE_TREATING_STOPS_AS_DETOURS': JSON.stringify(process.env.ALTERNATE_TREATING_STOPS_AS_DETOURS === 'true' || 'false'),
  'process.env.CACHING_ENABLED': JSON.stringify(process.env.CACHING_ENABLED === 'true' || 'false')
});

function cleanUpHostAddress(hostAddress) {
  return hostAddress.trimEnd().replace(/\/$/, '');
}


module.exports = {
  mode: isProd ? "production" : "development",
  entry: './src/index.tsx', 
  module: { 
    rules: [
      {
        test: /\.(css|sass|scss)$/,
        use: [
          process.env.NODE_ENV === 'production' 
            ? MiniCssExtractPlugin.loader 
            : 'style-loader',
          "css-loader", 
          "postcss-loader", 
          {
            loader: "sass-loader",
            options: {
              sassOptions: {
                indentedSyntax: true
              }
            }
          }]
      },
      {
        test: /\.(js|jsx|ts|tsx)$/, // Regex to include both JS and TS files
        exclude: /node_modules/,
        use: {
          loader: "babel-loader"
        }
      }, 
      {
        test: /\.(png|jpe?g|gif|svg|ico)$/i,
        type: 'asset/resource'
      }
    ]
  },
  resolve: {
    extensions: ['.js', '.jsx', '.ts', '.tsx', '.css', '.sass', '.scss'],
    alias: {
      Components: path.resolve(__dirname, 'src/components/'),
      Utils: path.resolve(__dirname, 'src/utils/'),
      Assets: path.resolve(__dirname, 'src/img/'),
      JS: path.resolve(__dirname, 'src/js/'),
      Style: path.resolve(__dirname, 'src/css/')
    }
  },
  plugins: [
    new HtmlWebPackPlugin({
      template: "./src/index.html",
      filename: "./index.html",
      templateParameters: { gaTag }
    }), 
    envPlugin,
    new CopyPlugin({
      patterns: [
        {
          from: "public",
          to: ".",
          transform: (content, absoluteFrom) =>
            absoluteFrom.endsWith('.html')
              ? content.toString().replace(GA_MARKER, gaTag)
              : content
        }
      ]
    }),
    new MiniCssExtractPlugin({
      filename: "[name].[contenthash].css",
      chunkFilename: "[id].[contenthash].css"
    })
  ],
  devServer: {
    allowedHosts: [
      process.env.ALLOWED_HOST_ADDRESS || 'localhost'
    ]
  },
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'bundle.[contenthash].js',
    publicPath: isProd ? './' : '/',
  },
  watchOptions: {
    poll: 1000,
  }
};

