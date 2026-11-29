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

module.exports = router;
