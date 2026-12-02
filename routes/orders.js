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
 * Calculate spaces purchased for a specific lesson from a single order document,
 * supporting both detailed `lessons` item arrays and legacy `lessonIds` + `spaces` shapes.
 */
function countSpacesForLessonInOrder(order, lessonIdStr) {
  if (Array.isArray(order.lessons) && order.lessons.length > 0) {
    const matchedItems = order.lessons.filter(
      (item) => item && String(item.lessonId || item._id || '') === lessonIdStr
    );
    if (matchedItems.length > 0) {
      return matchedItems.reduce((sum, item) => {
        const qty = Number(item.quantity ?? item.spaces ?? 1);
        return sum + (Number.isFinite(qty) && qty > 0 ? qty : 0);
      }, 0);
    }
  }

  if (Array.isArray(order.lessonIds) && order.lessonIds.length > 0) {
    const occurrences = order.lessonIds.filter((id) => String(id) === lessonIdStr).length;
    if (occurrences === 0) return 0;

    // Single-lesson order without itemized breakdown uses order.spaces directly
    if (order.lessonIds.length === 1) {
      const spacesNum = Number(order.spaces);
      return Number.isFinite(spacesNum) && spacesNum > 0 ? spacesNum : 1;
    }

    return occurrences;
  }

  if (order.lessonId && String(order.lessonId) === lessonIdStr) {
    const qty = Number(order.spaces ?? order.quantity ?? 1);
    return Number.isFinite(qty) && qty > 0 ? qty : 0;
  }

  return 0;
}

/**
 * GET /enrolment/:lessonid
 * Calculates how many spaces/slots have already been purchased for a lesson
 * across all documents in the 'order' collection.
 */
async function getEnrolment(req, res, next) {
  try {
    const { lessonid } = req.params;

    if (!lessonid || !isValidObjectId(lessonid)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: `Invalid lesson ID format: '${lessonid}'. Must be a 24-character hexadecimal string.`
      });
    }

    const db = getDB();
    const lessonObjectId = new ObjectId(lessonid);
    const idVariants = [lessonid, lessonObjectId];

    // Confirm the lesson exists before aggregating enrolment
    const lesson = await db.collection('lesson').findOne({
      $or: [{ _id: lessonObjectId }, { _id: lessonid }]
    });

    if (!lesson) {
      return res.status(404).json({
        error: 'Not Found',
        message: `Lesson with ID '${lessonid}' does not exist.`
      });
    }

    const matchingOrders = await db.collection('order').find({
      $or: [
        { lessonIds: { $in: idVariants } },
        { 'lessons.lessonId': { $in: idVariants } },
        { lessonId: { $in: idVariants } }
      ]
    }).toArray();

    const enrolment = matchingOrders.reduce(
      (total, order) => total + countSpacesForLessonInOrder(order, lessonid),
      0
    );

    res.status(200).json({
      lessonId: lessonid,
      enrolment
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /orders
 * Retrieves all order documents from the 'order' collection.
 * Enables examiners/administrators to review all submitted bookings.
 */
router.get('/', async (req, res, next) => {
  try {
    const db = getDB();
    const orders = await db.collection('order').find({}).sort({ createdAt: -1 }).toArray();
    res.status(200).json(orders);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /orders/:id
 * Retrieves a single order document by its 24-character hexadecimal ObjectId.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: `Invalid order ID format: '${id}'. Must be a 24-character hexadecimal string.`
      });
    }

    const db = getDB();
    const order = await db.collection('order').findOne({ _id: new ObjectId(id) });

    if (!order) {
      return res.status(404).json({
        error: 'Not Found',
        message: `Order with ID '${id}' was not found.`
      });
    }

    res.status(200).json(order);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /orders
 * Inserts a new order document into the 'order' collection.
 * 
 * Required fields in req.body:
 * - name: string (letters and spaces only, min 2 chars)
 * - phone: string (digits only, min 5 digits)
 * - lessonIds: array of valid 24-char ObjectIds (or single valid ObjectId string)
 * - spaces: positive integer (> 0)
 * 
 * Optional fields:
 * - lessons: detailed array of booked lessons [{ lessonId, topic, quantity, price }]
 * - totalPrice: total order amount in GBP
 */
router.post('/', async (req, res, next) => {
  try {
    const { name, phone, lessonIds, spaces, lessons, totalPrice } = req.body;

    // Validate customer name (must be a string containing letters and spaces only, min 2 characters)
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({
        error: 'Bad Request',
        message: "Order 'name' is required and must be at least 2 characters long."
      });
    }

    const trimmedName = name.trim();
    if (!/^[A-Za-z\s]+$/.test(trimmedName)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: "Order 'name' must contain letters and spaces only."
      });
    }

    // Validate phone number (must contain digits only, min 5 digits)
    const phoneStr = String(phone || '').trim();
    if (!phoneStr || !/^\d{5,}$/.test(phoneStr)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: "Order 'phone' is required and must contain at least 5 digits (numbers only)."
      });
    }

    // Validate lessonIds
    let normalizedLessonIds = [];
    if (Array.isArray(lessonIds)) {
      normalizedLessonIds = lessonIds;
    } else if (typeof lessonIds === 'string' && lessonIds.trim() !== '') {
      normalizedLessonIds = [lessonIds.trim()];
    }

    if (normalizedLessonIds.length === 0) {
      return res.status(400).json({
        error: 'Bad Request',
        message: "Order 'lessonIds' is required and must not be empty."
      });
    }

    // Validate that each lessonId is a valid MongoDB ObjectId
    for (const lid of normalizedLessonIds) {
      if (!isValidObjectId(String(lid))) {
        return res.status(400).json({
          error: 'Bad Request',
          message: `Invalid lesson ID format in 'lessonIds': '${lid}'. Each ID must be a 24-character hexadecimal string.`
        });
      }
    }

    // Validate spaces count (must be a positive integer > 0)
    const spacesNum = Number(spaces);
    if (!Number.isInteger(spacesNum) || spacesNum <= 0) {
      return res.status(400).json({
        error: 'Bad Request',
        message: "Order 'spaces' is required and must be a positive integer greater than 0."
      });
    }

    // Construct clean order document
    const newOrder = {
      name: trimmedName,
      phone: phoneStr,
      lessonIds: normalizedLessonIds,
      spaces: spacesNum,
      createdAt: new Date()
    };

    // Attach optional details if provided
    if (Array.isArray(lessons) && lessons.length > 0) {
      newOrder.lessons = lessons;
    }
    if (typeof totalPrice === 'number' && totalPrice >= 0) {
      newOrder.totalPrice = totalPrice;
    }

    const db = getDB();
    // insertOne inserts the new order document into the 'order' collection
    const result = await db.collection('order').insertOne(newOrder);

    // Return 201 Created status with the newly inserted order ID
    res.status(201).json({
      message: 'Order placed successfully',
      orderId: result.insertedId,
      order: {
        _id: result.insertedId,
        ...newOrder
      }
    });
  } catch (err) {
    next(err);
  }
});

// Attach getEnrolment handler for direct mounting in server.js
router.getEnrolment = getEnrolment;

module.exports = router;
