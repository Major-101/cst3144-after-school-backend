const express = require('express');
const { ObjectId } = require('mongodb');
const { getDB } = require('../db');

const router = express.Router();

/**
 * Helper to validate 24-character hexadecimal MongoDB ObjectId
 */
function isValidObjectId(id) {
  return ObjectId.isValid(id) && String(new ObjectId(id)) === id;
}

/**
 * Escape special regex characters to prevent regex syntax errors or injection
 */
function escapeRegex(value) {
  return value.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

/**
 * Build MongoDB $or conditions matching a teacher's firstName, lastName, or full name
 * (supports both nested `teacher: { firstName, lastName }` and top-level fields).
 */
function buildTeacherConditions(rawTeacherQuery) {
  const escaped = escapeRegex(String(rawTeacherQuery).trim());
  const regex = new RegExp(escaped, 'i');

  return [
    { 'teacher.firstName': regex },
    { 'teacher.lastName': regex },
    { firstName: regex },
    { lastName: regex },
    {
      $expr: {
        $regexMatch: {
          input: {
            $trim: {
              input: {
                $concat: [
                  { $ifNull: ['$teacher.firstName', { $ifNull: ['$firstName', ''] }] },
                  ' ',
                  { $ifNull: ['$teacher.lastName', { $ifNull: ['$lastName', ''] }] }
                ]
              }
            }
          },
          regex: escaped,
          options: 'i'
        }
      }
    }
  ];
}

/**
 * Extract normalized teacher object from a lesson document if present
 */
function extractTeacher(lesson) {
  const firstName = lesson.teacher?.firstName ?? lesson.firstName;
  const lastName = lesson.teacher?.lastName ?? lesson.lastName;
  if (!firstName || !lastName) return null;

  return {
    firstName: String(firstName).trim(),
    lastName: String(lastName).trim()
  };
}

/**
 * Search Lessons Handler
 * GET /search?q=... or GET /lessons/search?q=...
 *
 * Requirements:
 * 1. Reads 'q' or 'query' from req.query (plus optional 'teacher' filter).
 * 2. If both query and teacher filter are empty, returns all lessons.
 * 3. Uses case-insensitive regex matching across 'topic', 'location', 'teacher', 'price', and 'space'.
 * 4. Partial queries like 'ros' return 'Rose Hill' and 'cod' return 'Robotics & Coding'.
 * 5. Returns array of matching lesson documents as JSON.
 */
async function searchLessons(req, res, next) {
  try {
    const rawQuery = req.query.q || req.query.query || '';
    const query = String(rawQuery).trim();
    const rawTeacher = req.query.teacher || '';
    const teacherQuery = String(rawTeacher).trim();

    const db = getDB();
    const andClauses = [];

    if (query) {
      const escapedQuery = escapeRegex(query);
      const regex = new RegExp(escapedQuery, 'i');

      // Case-insensitive partial matching across topic, location, teacher, price, and space
      const conditions = [
        { topic: regex },
        { location: regex },
        ...buildTeacherConditions(query),
        {
          $expr: {
            $regexMatch: {
              input: { $toString: { $ifNull: ['$price', ''] } },
              regex: escapedQuery,
              options: 'i'
            }
          }
        },
        {
          $expr: {
            $regexMatch: {
              input: { $toString: { $ifNull: ['$space', ''] } },
              regex: escapedQuery,
              options: 'i'
            }
          }
        }
      ];

      // If query is a valid number, also include direct numeric equality matching
      const num = Number(query);
      if (!isNaN(num)) {
        conditions.push({ price: num });
        conditions.push({ space: num });
      }

      andClauses.push({ $or: conditions });
    }

    if (teacherQuery) {
      andClauses.push({ $or: buildTeacherConditions(teacherQuery) });
    }

    const filter =
      andClauses.length === 0 ? {} : andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

    const matchingLessons = await db.collection('lesson').find(filter).toArray();
    res.status(200).json(matchingLessons);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /teachers
 * Queries the 'lesson' collection via the native MongoDB driver and returns distinct teachers
 * with firstName, lastName, fullName, and lessonCount.
 */
async function getTeachers(req, res, next) {
  try {
    const db = getDB();
    const lessons = await db.collection('lesson').find({}).toArray();

    const teacherMap = new Map();
    for (const lesson of lessons) {
      const teacher = extractTeacher(lesson);
      if (!teacher) continue;

      const key = `${teacher.firstName.toLowerCase()}::${teacher.lastName.toLowerCase()}`;
      const existing = teacherMap.get(key);
      if (existing) {
        existing.lessonCount += 1;
      } else {
        teacherMap.set(key, {
          firstName: teacher.firstName,
          lastName: teacher.lastName,
          fullName: `${teacher.firstName} ${teacher.lastName}`,
          lessonCount: 1
        });
      }
    }

    const teachers = Array.from(teacherMap.values()).sort((a, b) => {
      const lastCmp = a.lastName.localeCompare(b.lastName);
      return lastCmp !== 0 ? lastCmp : a.firstName.localeCompare(b.firstName);
    });

    res.status(200).json(teachers);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /lessons/search
 * Mounted on lesson router for /lessons/search?q=...
 */
router.get('/search', searchLessons);

/**
 * GET /lessons
 * Retrieves all lesson documents from the 'lesson' collection,
 * optionally filtered by ?teacher=... (first name, last name, or full name).
 */
router.get('/', async (req, res, next) => {
  try {
    const rawTeacher = req.query.teacher || '';
    const teacherQuery = String(rawTeacher).trim();

    const filter = teacherQuery ? { $or: buildTeacherConditions(teacherQuery) } : {};

    const db = getDB();
    // find() returns a cursor; toArray() fetches matching documents into an array
    const lessons = await db.collection('lesson').find(filter).toArray();
    res.status(200).json(lessons);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /lessons/:id
 * Retrieves a single lesson document by its 24-character hexadecimal ObjectId.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    // Validate that the ID conforms to a 24-character hexadecimal ObjectId
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: `Invalid lesson ID format: '${id}'. Must be a 24-character hexadecimal string.`
      });
    }

    const db = getDB();
    const lesson = await db.collection('lesson').findOne({ _id: new ObjectId(id) });

    if (!lesson) {
      return res.status(404).json({
        error: 'Not Found',
        message: `Lesson with ID '${id}' does not exist.`
      });
    }

    res.status(200).json(lesson);
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /lessons/:id
 * Updates attributes on a lesson document in the 'lesson' collection.
 *
 * Key demo features:
 * 1. Validates that ':id' is a valid 24-character hexadecimal MongoDB ObjectId.
 * 2. Allows setting 'space' directly to ANY valid non-negative number.
 * 3. Prevents modifying the immutable '_id' field.
 * 4. Returns 404 if no lesson matched the ID.
 */
router.put('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    // Validate that the ID conforms to a 24-character hexadecimal ObjectId
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: `Invalid lesson ID format: '${id}'. Must be a 24-character hexadecimal string.`
      });
    }

    const updates = { ...req.body };

    // Never allow updating MongoDB's immutable _id
    delete updates._id;

    // Check that at least one field was provided in the request body
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Request body must contain at least one attribute to update.'
      });
    }

    // If 'space' is provided, cast and validate that it is a valid non-negative number
    if (updates.space !== undefined) {
      const spaceNum = Number(updates.space);
      if (isNaN(spaceNum) || spaceNum < 0) {
        return res.status(400).json({
          error: 'Bad Request',
          message: "Field 'space' must be a valid non-negative number (0 or greater)."
        });
      }
      updates.space = spaceNum;
    }

    // If 'price' is provided, validate it is non-negative
    if (updates.price !== undefined) {
      const priceNum = Number(updates.price);
      if (isNaN(priceNum) || priceNum < 0) {
        return res.status(400).json({
          error: 'Bad Request',
          message: "Field 'price' must be a valid non-negative number."
        });
      }
      updates.price = priceNum;
    }

    const db = getDB();
    // updateOne locates the document by _id and applies fields via the $set operator
    const result = await db.collection('lesson').updateOne(
      { _id: new ObjectId(id) },
      { $set: updates }
    );

    // If no document matched the query criteria, return a 404
    if (result.matchedCount === 0) {
      return res.status(404).json({
        error: 'Not Found',
        message: `Lesson with ID '${id}' does not exist.`
      });
    }

    res.status(200).json({
      message: 'Lesson updated successfully',
      matchedCount: result.matchedCount,
      modifiedCount: result.modifiedCount
    });
  } catch (err) {
    next(err);
  }
});

// Attach searchLessons and getTeachers handlers for direct mounting in server.js
router.searchLessons = searchLessons;
router.getTeachers = getTeachers;

module.exports = router;
