import base from './playwright.config';
export default { ...base, webServer: undefined, use: { ...base.use, ignoreHTTPSErrors: true } };
