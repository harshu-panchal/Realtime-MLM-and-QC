import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } });

const Counter = mongoose.model('LaundryCounter', counterSchema, 'laundry_counters');

/** The next number in a named series. Each number is handed out once. */
async function nextNumber(name) {
  const counter = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return counter.seq;
}

export { Counter, nextNumber };
