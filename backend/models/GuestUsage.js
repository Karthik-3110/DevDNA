const mongoose = require("mongoose");
const schema = new mongoose.Schema(
  {
    _id: String, // Firebase UID, unique even before secondary indexes are built
    // Existing documents can retain legacy repository IDs. They grant no rights.
    searches: {type:[{_id:false,key:String,username:String,lease:String,expires:Date,completedAt:Date}],default:[]},
    comparisons: { type: [{ _id: false, key: String, pair: String, profiles: Array }], default: [] },
    pending: { lease: String, expires: Date },
  },
  { timestamps: true, bufferCommands: false },
);
module.exports = mongoose.model("GuestUsage", schema);
