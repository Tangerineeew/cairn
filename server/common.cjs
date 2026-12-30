'use strict';

const { optional } = require('../shared/values.cjs');

// An expected refusal. `code` is what the client translates; `message` is for the log and for developers.
class Problem extends Error {
  constructor(status, code, message, answered) {
    super(message);
    this.status = status;
    // What another website answered, where that is why.
    this.answered = answered;
    this.code = code;
  }
}
const fail = (status, code, message, answered) => {
  throw new Problem(status, code, message, answered);
};

// `field` names what was refused, for the log; the client has already guided the person through its own form.
const valid = (value, field) => (value === undefined ? fail(400, 'invalid', field) : value);
const maybe = (value, check, field) => valid(optional(value, check), field);
const now = () => new Date().toISOString();

module.exports = { Problem, fail, valid, maybe, now };
