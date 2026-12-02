const dotenv = require('dotenv');
const { connectDB, closeDB } = require('../db');

dotenv.config();

/**
 * Default teacher assignments keyed by lesson topic.
 * Multiple lessons intentionally share teachers to support teacher filtering
 * and the GET /teachers aggregation endpoint.
 */
const TEACHER_BY_TOPIC = {
  'Robotics & Coding': { firstName: 'Amina', lastName: 'Patel' },
  'Web Development Basics': { firstName: 'Amina', lastName: 'Patel' },
  'Math Olympiad Prep': { firstName: 'David', lastName: 'Chen' },
  'Junior Chess Club': { firstName: 'David', lastName: 'Chen' },
  'Creative Writing': { firstName: 'Sarah', lastName: 'Jenkins' },
  'Public Speaking & Debate': { firstName: 'Sarah', lastName: 'Jenkins' },
  'Digital Art & Illustration': { firstName: 'Maya', lastName: 'Rao' },
  'Music & Keyboard': { firstName: 'Maya', lastName: 'Rao' },
  'Science Lab Explorers': { firstName: 'Liam', lastName: 'Foster' },
  'Eco & Gardening Club': { firstName: 'Liam', lastName: 'Foster' }
};

const FALLBACK_TEACHER = { firstName: 'Amina', lastName: 'Patel' };

/**
 * Idempotently assigns `teacher: { firstName, lastName }` to any lesson document
 * in the `lesson` collection that does not already have both teacher fields.
 * Existing fields (`topic`, `location`, `price`, `space`, `image`) are preserved.
 */
async function seedTeachers() {
  const db = await connectDB();
  const lessonCollection = db.collection('lesson');

  try {
    const lessons = await lessonCollection.find({}).toArray();
    let updatedCount = 0;

    for (const lesson of lessons) {
      const hasTeacher =
        lesson.teacher &&
        typeof lesson.teacher.firstName === 'string' &&
        lesson.teacher.firstName.trim() !== '' &&
        typeof lesson.teacher.lastName === 'string' &&
        lesson.teacher.lastName.trim() !== '';

      if (hasTeacher) {
        continue;
      }

      const assignedTeacher = TEACHER_BY_TOPIC[lesson.topic] || FALLBACK_TEACHER;

      await lessonCollection.updateOne(
        { _id: lesson._id },
        { $set: { teacher: assignedTeacher } }
      );
      updatedCount += 1;
      console.log(
        `[Seed] Assigned ${assignedTeacher.firstName} ${assignedTeacher.lastName} to "${lesson.topic}"`
      );
    }

    console.log(`[Seed] Complete. Checked ${lessons.length} lessons, updated ${updatedCount}.`);
  } finally {
    await closeDB();
  }
}

if (require.main === module) {
  seedTeachers().catch((err) => {
    console.error('[Seed Error]', err);
    process.exit(1);
  });
}

module.exports = {
  TEACHER_BY_TOPIC,
  seedTeachers
};
