const mongoose = require('mongoose');

// Employee email became optional: the old unique index on email treats every missing
// email as the same value, so drop it; the model creates a partial unique index instead.
const dropStrictEmployeeEmailIndex = async (connection) => {
  try {
    const coll = connection.collection('employees');
    const indexes = await coll.indexes();
    const strict = indexes.find((i) => i.key?.email === 1 && i.unique && !i.partialFilterExpression);
    if (strict) {
      await coll.dropIndex(strict.name);
      await require('../models/Employee').createIndexes();
      console.log(`Dropped old unique index ${strict.name} on employees.email`);
    }
  } catch (err) {
    if (err.codeName !== 'NamespaceNotFound') console.error('Employee email index check failed:', err.message);
  }
};

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    await dropStrictEmployeeEmailIndex(conn.connection);
  } catch (error) {
    console.error('❌ MongoDB connection error:', error.message);
    process.exit(1);
  }
};

module.exports = connectDB;
