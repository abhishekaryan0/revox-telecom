import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { switchingController } from "./switching.controller.js";

// Common middleware for all switching/routing routes
const guard = [authenticate, requireRole("SUPER_ADMIN", "ADMIN")];

// 1. ROUTING RULES ROUTER (/api/v1/routing)
export const routingRouter = Router();
routingRouter.use(...guard);
routingRouter.get("/rules", switchingController.getRules);
routingRouter.post("/rules", switchingController.createRule);
routingRouter.get("/rules/:id", switchingController.getRuleById);
routingRouter.put("/rules/:id", switchingController.updateRule);
routingRouter.patch("/rules/:id/status", switchingController.toggleRuleStatus);
routingRouter.delete("/rules/:id/conditions/:conditionId", switchingController.deleteRuleCondition);
routingRouter.delete("/rules/:id", switchingController.deleteRule);
routingRouter.post("/simulate", switchingController.simulateRoute);

// 1B. OPERATOR MASTER DATABASE (/api/v1/routing/operator-master)
routingRouter.get("/operator-master/countries", switchingController.getOperatorMasterCountries);
routingRouter.get("/operator-master/countries/:countryId/operators", switchingController.getOperatorMasterCountryOperators);
routingRouter.get("/operator-master/operators", switchingController.searchOperatorMasterOperators);
routingRouter.patch("/operator-master/operators/:id/status", requireRole("SUPER_ADMIN"), switchingController.toggleOperatorMasterStatus);
routingRouter.get("/operator-master/sync/status", switchingController.getOperatorMasterSyncStatus);
routingRouter.post("/operator-master/import/preview", requireRole("SUPER_ADMIN"), switchingController.previewOperatorMasterImport);
routingRouter.post("/operator-master/import/apply", requireRole("SUPER_ADMIN"), switchingController.applyOperatorMasterImport);

// 2. ROUTE GROUPS ROUTER (/api/v1/route-groups)
export const routeGroupRouter = Router();
routeGroupRouter.use(...guard);
routeGroupRouter.get("/", switchingController.getRouteGroups);
routeGroupRouter.post("/", switchingController.createRouteGroup);
routeGroupRouter.get("/:id", switchingController.getRouteGroupById);
routeGroupRouter.put("/:id", switchingController.updateRouteGroup);
routeGroupRouter.delete("/:id", switchingController.deleteRouteGroup);
routeGroupRouter.post("/:id/members", switchingController.addRouteGroupMember);
routeGroupRouter.put("/:id/members/:memberId", switchingController.updateRouteGroupMember);
routeGroupRouter.delete("/:id/members/:memberId", switchingController.deleteRouteGroupMember);
routeGroupRouter.patch("/:id/members/:memberId/status", switchingController.toggleMemberStatus);
routeGroupRouter.patch("/:id/members/:memberId/priority", switchingController.shiftMemberPriority);
routeGroupRouter.post("/:id/simulate", switchingController.simulateRouteGroup);

// Direct member routes (convenience endpoints used by frontend)
routeGroupRouter.put("/members/:memberId", switchingController.updateRouteGroupMember);
routeGroupRouter.delete("/members/:memberId", switchingController.deleteRouteGroupMember);
routeGroupRouter.patch("/members/:memberId/toggle", switchingController.toggleMemberStatus);
routeGroupRouter.patch("/members/:memberId/status", switchingController.toggleMemberStatus);
routeGroupRouter.patch("/members/:memberId/priority", switchingController.shiftMemberPriority);

// 3. FAILOVER ROUTER (/api/v1/failover)
export const failoverRouter = Router();
failoverRouter.use(...guard);
failoverRouter.get("/policies", switchingController.getFailoverPolicies);
failoverRouter.put("/policies/:id", switchingController.updateFailoverPolicy);
failoverRouter.get("/events", switchingController.getFailoverEvents);

// 4. DESTINATION ROUTER (/api/v1/destination)
export const destinationRouter = Router();
destinationRouter.use(...guard);
destinationRouter.post("/resolve", switchingController.resolveDestination);
destinationRouter.get("/countries", switchingController.getCountries);
destinationRouter.get("/networks", switchingController.getNetworks);
destinationRouter.get("/prefixes", switchingController.getPrefixes);

// 5. TRAFFIC ROUTER (/api/v1/traffic)
export const trafficRouter = Router();
trafficRouter.use(...guard);
trafficRouter.get("/summary", switchingController.getTrafficSummary);
trafficRouter.get("/messages", switchingController.getTrafficMessages);
trafficRouter.get("/messages/:id", switchingController.getMessageDetails);

// 6. UNIFIED SWITCHING ROUTER (/api/v1/switching)
export const switchingRouter = Router();
switchingRouter.use(...guard);
switchingRouter.use("/routing", routingRouter);
switchingRouter.use("/route-groups", routeGroupRouter);
switchingRouter.use("/failover", failoverRouter);
switchingRouter.use("/destination", destinationRouter);
switchingRouter.use("/traffic", trafficRouter);
