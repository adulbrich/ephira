const { TestEnvironment } = require("jest-environment-node");

/**
 * Lets one test file run in several time zones, through `setTimeZone(zone)`.
 *
 * A test sees a copy of `process.env`, so assigning TZ there never reaches
 * Node. This class runs outside the test's sandbox, where the assignment does,
 * and Node drops its cached zone when it happens.
 *
 * Opt in with `@jest-environment ./__tests__/helpers/timeZoneEnvironment.js`
 * in the file's first comment. The suite's own zone comes back afterwards.
 */
module.exports = class TimeZoneEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    this.suiteZone = process.env.TZ;
    this.global.setTimeZone = (zone) => {
      process.env.TZ = zone;
    };
  }

  async teardown() {
    // Assigning undefined would store the string "undefined".
    if (this.suiteZone === undefined) delete process.env.TZ;
    else process.env.TZ = this.suiteZone;
    await super.teardown();
  }
};
