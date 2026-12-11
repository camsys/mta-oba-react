import React from "react";
import {createServiceAlertInterface, createVehicleRtInterface} from "./DataModels";
import {
    updatedTimeIdentifier,stopSortedFutureVehicleDataIdentifier,upcomingServiceIdentifier
} from "../../components/util/VehicleStateComponent";
import {OBA} from "../oba";
import log from 'loglevel';
import {getSearchTermAdditions} from "./keyWordsAndSupportUtils.ts"







function extractData (stopId,siri){
    let update= false;
    log.info("extractData for siri stop ",stopId,siri)
    let keyword = "serviceAlert & vehicle"
    let upcomingService = new Map()
    siri?.stop?.routesAvailable?.forEach(route => route.directions?.forEach(dir => {
        if(typeof dir.hasUpcomingScheduledService === "boolean"){
            upcomingService.set(route.id.replace("+","-SBS") + "_" + dir.directionId, dir.hasUpcomingScheduledService)
        }
    }))
    siri = siri?.siri
    let lastCallTime = siri?.Siri?.ServiceDelivery?.ResponseTimestamp
    log.info("siri stop lastCallTime",lastCallTime)
    let [vehicleDataMap,serviceAlertDataMap,stopsToVehiclesMap,stopsToExtendedVehiclesMap] =
        [new Map(), new Map(),new Map(),new Map()]

    let stopActivity = siri?.Siri?.ServiceDelivery?.StopMonitoringDelivery
    log.info("siri stop activity",stopActivity)
    stopActivity = stopActivity!=null ? stopActivity[0]?.MonitoredStopVisit : null
    log.info("siri stop vehicles found:",stopActivity)
    if (stopActivity != null && stopActivity.length != 0) {
        update = true;
        for (let i = 0; i < stopActivity.length; i++) {
            OBA.Util.trace("siri stop processing vehicle #" + i);
            let mvj = stopActivity[i].MonitoredVehicleJourney
            let vehicleDatum = createVehicleRtInterface(mvj,OBA.Util.ISO8601StringToDate(lastCallTime))
            vehicleDataMap.set(mvj.VehicleRef,vehicleDatum)
            let vehicles = stopsToVehiclesMap.get(vehicleDatum.nextStop)
            if(vehicles===null || typeof vehicles === "undefined"){
                vehicles = []
                stopsToVehiclesMap.set(vehicleDatum.nextStop,vehicles)
            }
            vehicles.push(vehicleDatum)
            vehicles = stopsToExtendedVehiclesMap.get(vehicleDatum.nextStop)
            if(vehicles===null || typeof vehicles === "undefined"){
                vehicles = []
                stopsToExtendedVehiclesMap.set(vehicleDatum.nextStop,vehicles)
            }
            vehicles.push(vehicleDatum)
        };
        log.info('siri stop processed vehicles')
    } else {
        log.info('no '+keyword+' recieved. not processing '+keyword)
    }

    let serviceAlertActivity = siri?.Siri?.ServiceDelivery?.SituationExchangeDelivery
    serviceAlertActivity = serviceAlertActivity==null? null :serviceAlertActivity[0]?.Situations?.PtSituationElement
    log.info("siri stop service alerts found:", serviceAlertActivity)
    if (serviceAlertActivity != null) {
        update = true;
        log.info("siri stop service alerts found:", serviceAlertActivity)
        for (let i = 0; i < serviceAlertActivity.length; i++) {
            let situationElement = serviceAlertActivity[i]
            // log.info("siri stop processing service alert:", situationElement)
            let effects = situationElement.Affects.VehicleJourneys.AffectedVehicleJourney
            log.info(effects)
            const routesWithServiceAlerts = {}
            effects.forEach((effect)=>{
                let delim = "_"
                // todo: externalize target for ease of reference & to easily generate multiple target types
                let serviceAlertTarget = effect?.LineRef
                let alerts
                alerts = serviceAlertDataMap.get(serviceAlertTarget)
                alerts = alerts==null? [] : alerts
                alerts.push(createServiceAlertInterface(situationElement))
                // log.info("siri stop adding service alert: ",serviceAlertTarget,alerts)
                serviceAlertDataMap.set(serviceAlertTarget,alerts)
                serviceAlertTarget = effect?.LineRef + delim + effect?.DirectionRef
                alerts = serviceAlertDataMap.get(serviceAlertTarget)
                alerts = alerts==null? [] : alerts
                alerts.push(createServiceAlertInterface(situationElement))
                // log.info("adding service alert: ",serviceAlertTarget,alerts)
                serviceAlertDataMap.set(serviceAlertTarget,alerts)
            })
            log.info("siri stop processing service alert: ",situationElement)
        };
        log.info("siri stop maps made via siri: ",[vehicleDataMap,serviceAlertDataMap,stopsToVehiclesMap])
        log.info('siri stop processed '+keyword)
    } else {
        log.info('no '+keyword+' recieved. not processing '+keyword)
    }
    log.info("maps made via siri stop : ",[vehicleDataMap,serviceAlertDataMap,stopsToVehiclesMap,stopsToExtendedVehiclesMap])
    return [[stopId,vehicleDataMap,serviceAlertDataMap,stopsToVehiclesMap,stopsToExtendedVehiclesMap,lastCallTime,upcomingService],update]
}


function updateVehiclesState(updates,refreshedStopIds,setState){

    let stateFunc = (prevState) => {
        let newState = {...prevState}
        Object.keys(newState).filter(key => key.endsWith(stopSortedFutureVehicleDataIdentifier)).forEach(key =>
            newState[key] = new Map([...newState[key]].filter(([stopId]) => !refreshedStopIds.includes(stopId))))
        newState.renderCounter = prevState.renderCounter + 1
        Object.entries(updates).forEach(([key, val]) => {newState[key]=val})
        return newState
    }
    setState(stateFunc);
}

const fetchAndProcessStopMonitoring = async ([stopId,targetAddress]) =>{
    log.info("searching for siri stop at: ",targetAddress)
    return fetch(targetAddress)
        .then((response) => {
            if (!response.ok) throw new Error("siri stop call failed with HTTP " + response.status)
            return response.json()
        })
        .then((siri) => {
            log.info("reading serviceAlert & vehicle for stop from " + targetAddress)
            let processedData = extractData(stopId,siri)
            let update = processedData[1]
            log.info("should update stop serviceAlert & vehicle state?",update)
            // return it even with no vehicles, so the stop card can tell the call came back empty vs hasn't come back yet
            return processedData[0]
        })
        .catch((error) => {
            log.error(error);
        });


}

const mergeSiri = (dataObjsList) =>{
    return dataObjsList.reduce((combinedRoutes, vehiclesForRouteObj) => {
        Object.entries(vehiclesForRouteObj).forEach(
            ([routeInfoIdentifier, routeObj]) => {
                if(routeInfoIdentifier.includes(updatedTimeIdentifier)){
                    combinedRoutes[routeInfoIdentifier] = routeObj
                }
                else if(combinedRoutes[routeInfoIdentifier] !==null && combinedRoutes[routeInfoIdentifier] !==undefined
                    && routeObj !==null && routeObj !==undefined && typeof routeObj === "object"
                ){
                    routeObj.forEach((siriData, siriIdentifier) => {
                        combinedRoutes[routeInfoIdentifier].set(siriIdentifier, siriData)}
                    )}
                else{combinedRoutes[routeInfoIdentifier] = routeObj}})
        return combinedRoutes
    })
}

const siriGetAndSetVehiclesForStopMonitoring = (targetAddresses,vehicleState, setState) =>{
    return siriGetAndSetVehicles(targetAddresses,vehicleState, setState,fetchAndProcessStopMonitoring)
}

const siriGetAndSetVehicles = (targetAddresses,vehicleState, setState, dataProcessFunction) =>
{
    let refreshedStopIds = []
    let getData = async () => {
        log.info("siri stop seeks promises from ", targetAddresses)
        let returnedPromises = await Promise.all(targetAddresses.map(adr => dataProcessFunction(adr)))
        log.info("siri stop promises recieved ", returnedPromises)
        let dataObjsList = returnedPromises.filter(
            (result) => result !== null && typeof result !== "undefined" && result!==undefined)
        log.info("siri stop promises filtered",dataObjsList)
        refreshedStopIds = dataObjsList.map(([stopId]) => stopId)
        dataObjsList = dataObjsList.map(
                ([stopId, vehicleDataList, serviceAlertDataList, stopsToVehicles,stopsToExtendedVehiclesMap, lastCallTime, upcomingService]) => {
                 log.info("siri stop data found: ", vehicleDataList, serviceAlertDataList, stopsToVehicles,stopsToExtendedVehiclesMap)
                // turn them into a list by route
                // then get them into <state route&keyword-> <map stopIden -> vehicles>>
                // not sure we'll stick with this, but it's fast and dirty because it needs to happen
                // before backend support for timing
                // todo: pls fix w/ proper backend support
                let dataObj = {}
                dataObj[stopId + updatedTimeIdentifier] = lastCallTime
                dataObj[stopId + upcomingServiceIdentifier] = upcomingService
                if(stopsToExtendedVehiclesMap.get(stopId) !== null &&  stopsToExtendedVehiclesMap.get(stopId) !== undefined){
                    log.info("siri stop data found: ", stopsToExtendedVehiclesMap.get(stopId))
                    Object.entries(stopsToExtendedVehiclesMap.get(stopId)).forEach(
                        ([key,siriObj]) => {
                            let routeAndDir = siriObj.routeId +"_"+siriObj.direction
                            let mapOfStopsToVehicles = dataObj[routeAndDir +  stopSortedFutureVehicleDataIdentifier]
                            if(typeof mapOfStopsToVehicles === "undefined"){
                                mapOfStopsToVehicles = new Map()
                                dataObj[routeAndDir + stopSortedFutureVehicleDataIdentifier] = mapOfStopsToVehicles
                                dataObj[routeAndDir + updatedTimeIdentifier] = lastCallTime
                                mapOfStopsToVehicles.set(stopId,[siriObj])
                            } else {
                                mapOfStopsToVehicles.get(stopId).push(siriObj)
                            }
                        }
                    )
                    dataObj[stopId + stopSortedFutureVehicleDataIdentifier] = stopsToExtendedVehiclesMap
                }
                return dataObj
            })
        if (dataObjsList.length === 0) {
            return null
        }
        log.info("combining siri stop objs",dataObjsList)
        let siriCombinedDataObj = mergeSiri(dataObjsList)
        log.info("siri stop data found: ", siriCombinedDataObj)
        return siriCombinedDataObj

    }
    getData().then((processedData) => {
        log.info("siri stop data processedData", processedData)
        processedData != null ? updateVehiclesState(processedData, refreshedStopIds, setState) : null
        log.info("siri stop  data state", vehicleState)
    }).catch((x) => log.info("siri stop call issue!", x))
}


export const siriGetVehiclesForStopViewEffect = (currentCard, vehicleState, setState ) => {
    let stopIdList =  currentCard.stopIdList
    let baseTargetAddress = "https://" + process.env.ENV_ADDRESS + "/" + process.env.STOP_MONITORING_ENDPOINT
    // let baseTargetAddress = "https://" + process.env.ENV_ADDRESS + ""
    log.info("looking for Siri Data for stops!",stopIdList)

    let targetAddresses = []
    targetAddresses = [... stopIdList].map((stopId)=>{
        return [stopId,baseTargetAddress+ "stopId=" + stopId.replace("+","%2B")+getSearchTermAdditions(currentCard)];
    })
    log.info("siri stop data target addresses ", targetAddresses)

    return siriGetAndSetVehiclesForStopMonitoring(targetAddresses,vehicleState,setState)
}
