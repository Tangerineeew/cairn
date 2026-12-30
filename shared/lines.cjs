'use strict';

// How a criterion stands in the form and in the details: `auto` leaves it to its type and content, `whole` gives it a line of its own, and
// any other word names the line it shares. So being beside others and beside whom is one setting, and the two cannot disagree.
const AUTO = 'auto';
const WHOLE = 'whole';
const isLine = (value) => typeof value === 'string' && /^[\w-]{1,64}$/.test(value);
const isShared = (line) => line !== AUTO && line !== WHOLE;

// A line is made of neighbours, two at least, and has the name `nameOf` gives its first. Whoever is left alone in one is `auto` again.
function settled(list, nameOf) {
  let name = AUTO;
  return list.map((one, at) => {
    const isWith = (other) => isShared(one.line) && other?.line === one.line;
    if (!isWith(list[at - 1])) name = isWith(list[at + 1]) ? nameOf(one) : AUTO;
    return isShared(one.line) && one.line !== name ? { ...one, line: name } : one;
  });
}

module.exports = { AUTO, WHOLE, isLine, isShared, settled };
